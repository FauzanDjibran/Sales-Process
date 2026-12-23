"use server";

import { revalidatePath } from "next/cache";
import { type Actor } from "@/lib/erp/access";
import { authorizeAction } from "@/lib/erp/auth";
import { isAccessDenied } from "@/lib/erp/auth-errors";
import {
  createReturnDecision,
  transitionReturnDecision,
  updateReturnDecision,
  type ReturnDecisionHeaderInput,
  type ReturnDecisionLineInput,
  type ReturnDecisionResult,
} from "@/lib/erp/return-decision";
import { creditedOnReceiptLines, liveDecisionCreditRefusal } from "@/lib/erp/ar-credit-note";
import { liveDecisionNoteRefusal } from "@/lib/erp/delivery-note";
import type { Prisma } from "@/generated/prisma/client";
import { RETURN_DECISION_TRANSITIONS, type ReturnDecisionAction } from "@/lib/erp/return-decision-workflow";

/**
 * The Keputusan Retur's write path (P413). The permission is checked here;
 * every rule is in `lib/erp/return-decision.ts`, which is handed what Credit
 * Notes already took because Finance is not its to read (§3.1).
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
  revalidatePath("/sales/return-decision");
  if (id) revalidatePath(`/sales/return-decision/${id}`);
  // The Sales Return shows where its goods stand.
  revalidatePath("/sales/return", "layout");
  // An Open one is what a Credit Note and a Delivery Note are made from.
  revalidatePath("/finance/invoice/credit-note", "layout");
  revalidatePath("/inventory/delivery-note", "layout");
}

export async function createReturnDecisionAction(header: ReturnDecisionHeaderInput, lines: ReturnDecisionLineInput[]): Promise<ReturnDecisionResult> {
  const g = await authorize("SALES_RETURN_DECISION_CREATE");
  if (!g.ok) return g.denial;
  const result = await createReturnDecision(header, lines, g.actor.user.id, creditedOnReceiptLines);
  if (result.ok) revalidate(result.id);
  return result;
}

export async function updateReturnDecisionAction(id: number, header: ReturnDecisionHeaderInput, lines: ReturnDecisionLineInput[]): Promise<ReturnDecisionResult> {
  const g = await authorize("SALES_RETURN_DECISION_EDIT");
  if (!g.ok) return g.denial;
  const result = await updateReturnDecision(id, header, lines, g.actor.user.id, creditedOnReceiptLines);
  if (result.ok) revalidate(id);
  return result;
}

/** A Draft carrying it out would take what Tutup gives back. */
const closeGuard = async (tx: Prisma.TransactionClient, id: number) => (await liveDecisionCreditRefusal(tx, id)) ?? liveDecisionNoteRefusal(tx, id);

export type ReturnDecisionTransitionActionResult = { ok: true; message: string } | { ok: false; errors: Record<string, string> };

export async function transitionReturnDecisionAction(id: number, action: ReturnDecisionAction, reason?: string): Promise<ReturnDecisionTransitionActionResult> {
  const transition = RETURN_DECISION_TRANSITIONS[action];
  if (!transition) return { ok: false, errors: { _form: "Aksi tidak dikenal." } };
  const g = await authorize(transition.permission);
  if (!g.ok) return g.denial;
  try {
    const result = await transitionReturnDecision(id, action, g.actor.user.id, creditedOnReceiptLines, reason, action === "close" ? closeGuard : undefined);
    if (!result.ok) return result;
  } catch (error) {
    return { ok: false, errors: { _form: error instanceof Error ? error.message : "Gagal diproses." } };
  }
  revalidate(id);
  return { ok: true, message: transition.done };
}
