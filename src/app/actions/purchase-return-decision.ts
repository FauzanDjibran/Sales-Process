"use server";

import { revalidatePath } from "next/cache";
import { type Actor } from "@/lib/erp/access";
import { authorizeAction } from "@/lib/erp/auth";
import { isAccessDenied } from "@/lib/erp/auth-errors";
import {
  createPurchaseReturnDecision,
  transitionPurchaseReturnDecision,
  updatePurchaseReturnDecision,
  type PurchaseReturnDecisionHeaderInput,
  type PurchaseReturnDecisionLineInput,
  type PurchaseReturnDecisionResult,
} from "@/lib/erp/purchase-return-decision";
import { livePurchaseDecisionCreditRefusal } from "@/lib/erp/ap-credit-note";
import { livePurchaseDecisionReceiptRefusal } from "@/lib/erp/receipt-note";
import type { Prisma } from "@/generated/prisma/client";
import { PURCHASE_RETURN_DECISION_TRANSITIONS, type ReturnDecisionAction } from "@/lib/erp/return-decision-workflow";

/**
 * The Keputusan Retur Pembelian's write path (P423). The permission is checked
 * here; every rule is in `lib/erp/purchase-return-decision.ts`.
 */

type Guard = { ok: true; actor: Actor } | { ok: false; denial: { ok: false; errors: Record<string, string> } };

async function authorize(code: string): Promise<Guard> {
  try {
    return { ok: true, actor: await authorizeAction(code) };
  } catch (error) {
    if (isAccessDenied(error)) return { ok: false, denial: { ok: false, errors: { _form: error.message } } };
    throw error;
  }
}

function revalidate(id?: number) {
  revalidatePath("/purchasing/return-decision");
  if (id) revalidatePath(`/purchasing/return-decision/${id}`);
  // The Purchase Return shows where its goods stand.
  revalidatePath("/purchasing/return", "layout");
  // An Open one is what a Credit Note Pembelian and a Receipt Note are made from.
  revalidatePath("/finance/invoice/purchase-credit-note", "layout");
  revalidatePath("/inventory/receipt-note", "layout");
}

export async function createPurchaseReturnDecisionAction(header: PurchaseReturnDecisionHeaderInput, lines: PurchaseReturnDecisionLineInput[]): Promise<PurchaseReturnDecisionResult> {
  const g = await authorize("PURCHASE_RETURN_DECISION_CREATE");
  if (!g.ok) return g.denial;
  const result = await createPurchaseReturnDecision(header, lines, g.actor.user.id);
  if (result.ok) revalidate(result.id);
  return result;
}

export async function updatePurchaseReturnDecisionAction(id: number, header: PurchaseReturnDecisionHeaderInput, lines: PurchaseReturnDecisionLineInput[]): Promise<PurchaseReturnDecisionResult> {
  const g = await authorize("PURCHASE_RETURN_DECISION_EDIT");
  if (!g.ok) return g.denial;
  const result = await updatePurchaseReturnDecision(id, header, lines, g.actor.user.id);
  if (result.ok) revalidate(id);
  return result;
}

/** A Draft carrying it out would take what Tutup gives back. */
const closeGuard = async (tx: Prisma.TransactionClient, id: number) => (await livePurchaseDecisionCreditRefusal(tx, id)) ?? livePurchaseDecisionReceiptRefusal(tx, id);

export async function transitionPurchaseReturnDecisionAction(
  id: number,
  action: ReturnDecisionAction,
  reason?: string
): Promise<{ ok: true; message: string } | { ok: false; errors: Record<string, string> }> {
  const transition = PURCHASE_RETURN_DECISION_TRANSITIONS[action];
  if (!transition) return { ok: false, errors: { _form: "Aksi tidak dikenal." } };
  const g = await authorize(transition.permission);
  if (!g.ok) return g.denial;
  try {
    const result = await transitionPurchaseReturnDecision(id, action, g.actor.user.id, reason, action === "close" ? closeGuard : undefined);
    if (!result.ok) return result;
  } catch (error) {
    return { ok: false, errors: { _form: error instanceof Error ? error.message : "Gagal diproses." } };
  }
  revalidate(id);
  return { ok: true, message: transition.done };
}
