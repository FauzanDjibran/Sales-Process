"use server";

import { revalidatePath } from "next/cache";
import { type Actor } from "@/lib/erp/access";
import { authorizeAction } from "@/lib/erp/auth";
import { isAccessDenied } from "@/lib/erp/auth-errors";
import {
  createPermitRealization,
  transitionPermitRealization,
  updatePermitRealization,
  type PermitRealizationInput,
  type PermitRealizationResult,
} from "@/lib/erp/permit-realization";
import { PERMIT_REALIZATION_TRANSITIONS, type PermitRealizationAction } from "@/lib/erp/permit-realization-workflow";
import { paidPermitCostRefusal } from "@/lib/erp/cash-payment";
import { liveInvoiceOfRealizationRefusal } from "@/lib/erp/permit-invoice";
import type { Prisma } from "@/generated/prisma/client";

/**
 * The Realisasi Perizinan's write path (P397). The permission is checked here;
 * every rule is in `lib/erp/permit-realization.ts`. Batalkan of an issued one
 * is refused once a posted Biaya Perizinan paid it (RZ10); the guard is
 * composed here, as is a live Invoice Perizinan billing it (P397 step 5).
 */

/** Paid by Biaya Perizinan, or billed by a live Invoice Perizinan: either refuses Batalkan. */
const cancelGuard = async (tx: Prisma.TransactionClient, id: number) =>
  (await paidPermitCostRefusal(tx, id)) ?? (await liveInvoiceOfRealizationRefusal(tx, id));

type Guard =
  | { ok: true; actor: Actor }
  | { ok: false; denial: { ok: false; errors: Record<string, string> } };

async function authorize(code: string): Promise<Guard> {
  try {
    return { ok: true, actor: await authorizeAction(code) };
  } catch (error) {
    if (isAccessDenied(error)) return { ok: false, denial: { ok: false, errors: { _form: error.message } } };
    throw error;
  }
}

function revalidate(id?: number, requestId?: number | null) {
  revalidatePath("/sales/permit-realization");
  if (id) revalidatePath(`/sales/permit-realization/${id}`);
  if (requestId) revalidatePath(`/sales/permit/${requestId}`);
}

export async function createPermitRealizationAction(input: PermitRealizationInput): Promise<PermitRealizationResult> {
  const g = await authorize("PERMIT_REALIZATION_CREATE");
  if (!g.ok) return g.denial;
  const result = await createPermitRealization(input, g.actor.user.id);
  if (result.ok) revalidate(result.id, input.permit_request_id);
  return result;
}

export async function updatePermitRealizationAction(id: number, input: PermitRealizationInput): Promise<PermitRealizationResult> {
  const g = await authorize("PERMIT_REALIZATION_EDIT");
  if (!g.ok) return g.denial;
  const result = await updatePermitRealization(id, input, g.actor.user.id);
  if (result.ok) revalidate(id, input.permit_request_id);
  return result;
}

export type PermitRealizationTransitionActionResult =
  | { ok: true; message: string }
  | { ok: false; errors: Record<string, string> };

export async function transitionPermitRealizationAction(
  id: number,
  action: PermitRealizationAction,
  reason?: string
): Promise<PermitRealizationTransitionActionResult> {
  const transition = PERMIT_REALIZATION_TRANSITIONS[action];
  if (!transition) return { ok: false, errors: { _form: "Aksi tidak dikenal." } };
  const g = await authorize(transition.permission);
  if (!g.ok) return g.denial;
  try {
    const result = await transitionPermitRealization(id, action, g.actor.user.id, reason, action === "cancel" ? cancelGuard : undefined);
    if (!result.ok) return result;
  } catch (error) {
    return { ok: false, errors: { _form: error instanceof Error ? error.message : "Gagal diproses." } };
  }
  revalidate(id);
  revalidatePath("/sales/permit", "layout");
  return { ok: true, message: transition.done };
}
