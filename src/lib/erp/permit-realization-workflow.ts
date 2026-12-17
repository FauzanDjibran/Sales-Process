import type { IconName } from "@/components/icon";
import type { ActionTone } from "./header-actions";
import type { PermissionCode } from "./permissions";

/**
 * The Realisasi Perizinan's lifecycle (P397 RZ10): Draft → Terbitkan →
 * Diterbitkan; Batalkan with a reason from Draft, or from Diterbitkan while no
 * Invoice Perizinan or posted Biaya Perizinan names it. Posts nothing at any
 * step. Client-safe: the form and the header buttons read it.
 */

export type PermitRealizationStatus = "Draft" | "Issued" | "Cancelled";

export type PermitRealizationAction = "issue" | "cancel";

export const PERMIT_REALIZATION_ACTIONS: PermitRealizationAction[] = ["cancel", "issue"];

export type PermitRealizationTransition = {
  label: string;
  permission: PermissionCode;
  from: PermitRealizationStatus[];
  to: PermitRealizationStatus;
  icon: IconName;
  tone: ActionTone;
  title: string;
  body: string;
  confirmLabel: string;
  reason?: string;
  done: string;
};

export const PERMIT_REALIZATION_TRANSITIONS: Record<PermitRealizationAction, PermitRealizationTransition> = {
  issue: {
    label: "Terbitkan",
    permission: "PERMIT_REALIZATION_ISSUE",
    from: ["Draft"],
    to: "Issued",
    icon: "send",
    tone: "primary",
    title: "Terbitkan Realisasi Perizinan",
    body:
      "Realisasi dikunci: perizinan dan harga realisasinya menjadi dasar Biaya Perizinan dan " +
      "Invoice Perizinan. Tidak ada journal, piutang atau hutang — biaya dibukukan saat " +
      "dibayar, pendapatan saat invoice diposting.",
    confirmLabel: "Ya, Terbitkan",
    done: "Realisasi Perizinan diterbitkan",
  },
  cancel: {
    label: "Batalkan",
    permission: "PERMIT_REALIZATION_CANCEL",
    from: ["Draft", "Issued"],
    to: "Cancelled",
    icon: "block",
    tone: "danger",
    title: "Batalkan Realisasi Perizinan",
    body:
      "Realisasi ditandai Dibatalkan dan perizinannya dapat direalisasi lagi. Ditolak bila " +
      "sudah ditagih Invoice Perizinan atau biayanya sudah dibayar. Status ini final.",
    confirmLabel: "Ya, Batalkan",
    reason: "Mengapa realisasi ini dibatalkan…",
    done: "Realisasi Perizinan dibatalkan",
  },
};

export function permitRealizationTransitionAllowed(action: PermitRealizationAction, status: PermitRealizationStatus): boolean {
  return PERMIT_REALIZATION_TRANSITIONS[action].from.includes(status);
}

export function permitRealizationIsEditable(status: PermitRealizationStatus): boolean {
  return status === "Draft";
}

export type PermitRealizationAbilities = { create: boolean; edit: boolean; issue: boolean; cancel: boolean };

export function permitRealizationAbilities(permissions: Iterable<string>): PermitRealizationAbilities {
  const held = permissions instanceof Set ? permissions : new Set(permissions);
  return {
    create: held.has("PERMIT_REALIZATION_CREATE"),
    edit: held.has("PERMIT_REALIZATION_EDIT"),
    issue: held.has("PERMIT_REALIZATION_ISSUE"),
    cancel: held.has("PERMIT_REALIZATION_CANCEL"),
  };
}

export function availablePermitRealizationActions(
  status: PermitRealizationStatus,
  can: PermitRealizationAbilities
): PermitRealizationAction[] {
  return PERMIT_REALIZATION_ACTIONS.filter((a) => permitRealizationTransitionAllowed(a, status) && can[a]);
}

export const PERMIT_REALIZATION_STATUS_TEXT: Record<PermitRealizationStatus, string> = {
  Draft: "Draft",
  Issued: "Diterbitkan",
  Cancelled: "Dibatalkan",
};

export const PERMIT_REALIZATION_STATUS_BADGE: Record<PermitRealizationStatus, string> = {
  Draft: "s-warn",
  Issued: "s-ok",
  Cancelled: "s-mute",
};
