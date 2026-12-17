"use server";

import { revalidatePath } from "next/cache";
import { type Actor } from "@/lib/erp/access";
import { authorizeAction } from "@/lib/erp/auth";
import { isAccessDenied } from "@/lib/erp/auth-errors";
import {
  createPermitRequest,
  transitionPermitRequest,
  updatePermitRequest,
  type PermitRequestHeaderInput,
  type PermitRequestLineInput,
  type PermitRequestResult,
} from "@/lib/erp/permit-request";
import { PERMIT_REQUEST_TRANSITIONS, type PermitRequestAction } from "@/lib/erp/permit-request-workflow";
import { liveAdvanceRefusal } from "@/lib/erp/permit-advance";
import { draftPermitInvoiceRefusal } from "@/lib/erp/permit-invoice";
import { draftRealizationRefusal, liveRealizationRefusal } from "@/lib/erp/permit-realization";
import type { Prisma } from "@/generated/prisma/client";

type Refusal = (tx: Prisma.TransactionClient, id: number) => Promise<string | null>;
/** The first refusal of several guards, or null. */
const firstOf = (...guards: Refusal[]): Refusal => async (tx, id) => {
  for (const g of guards) {
    const why = await g(tx, id);
    if (why) return why;
  }
  return null;
};

/**
 * The Pengajuan Perizinan's write path. The permission is checked here; every
 * rule is in `lib/erp/permit-request.ts`, where the tests can reach it. Where
 * a step depends on another module's documents (an advance on it, an Invoice
 * Draft on it), the guard is composed here.
 */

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

function revalidate(id?: number) {
  revalidatePath("/sales/permit");
  if (id) revalidatePath(`/sales/permit/${id}`);
}

export async function createPermitRequestAction(
  header: PermitRequestHeaderInput,
  lines: PermitRequestLineInput[]
): Promise<PermitRequestResult> {
  const g = await authorize("PERMIT_REQUEST_CREATE");
  if (!g.ok) return g.denial;
  const result = await createPermitRequest(header, lines, g.actor.user.id);
  if (result.ok) revalidate(result.id);
  return result;
}

export async function updatePermitRequestAction(
  id: number,
  header: PermitRequestHeaderInput,
  lines: PermitRequestLineInput[]
): Promise<PermitRequestResult> {
  const g = await authorize("PERMIT_REQUEST_EDIT");
  if (!g.ok) return g.denial;
  const result = await updatePermitRequest(id, header, lines, g.actor.user.id);
  if (result.ok) revalidate(id);
  return result;
}

export type PermitRequestTransitionActionResult =
  | { ok: true; message: string }
  | { ok: false; errors: Record<string, string> };

export async function transitionPermitRequestAction(
  id: number,
  action: PermitRequestAction,
  reason?: string
): Promise<PermitRequestTransitionActionResult> {
  const transition = PERMIT_REQUEST_TRANSITIONS[action];
  if (!transition) return { ok: false, errors: { _form: "Aksi tidak dikenal." } };
  const g = await authorize(transition.permission);
  if (!g.ok) return g.denial;
  try {
    // Batalkan is refused while an Uang Muka or a Realisasi on it is live (RZ3),
    // Tutup while a Realisasi or an Invoice Perizinan on it is Draft (RZ4); the
    // modules meet here, not in each other.
    const guard =
      action === "cancel"
        ? firstOf(liveAdvanceRefusal, liveRealizationRefusal)
        : action === "close"
          ? firstOf(draftRealizationRefusal, draftPermitInvoiceRefusal)
          : undefined;
    const result = await transitionPermitRequest(id, action, g.actor.user.id, reason, guard);
    if (!result.ok) return result;
  } catch (error) {
    return { ok: false, errors: { _form: error instanceof Error ? error.message : "Gagal diproses." } };
  }
  revalidate(id);
  return { ok: true, message: transition.done };
}
