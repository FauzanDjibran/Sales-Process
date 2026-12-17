"use server";

import { revalidatePath } from "next/cache";
import { type Actor } from "@/lib/erp/access";
import { authorizeAction } from "@/lib/erp/auth";
import { isAccessDenied } from "@/lib/erp/auth-errors";
import {
  createRedelivery,
  transitionRedelivery,
  updateRedelivery,
  type RedeliveryHeaderInput,
  type RedeliveryLineInput,
  type RedeliveryResult,
} from "@/lib/erp/sales-redelivery";
import { liveRedeliveryNoteRefusal } from "@/lib/erp/delivery-note";
import { REDELIVERY_TRANSITIONS, type RedeliveryAction } from "@/lib/erp/sales-redelivery-workflow";

/**
 * The Pengajuan Pengiriman Kembali's write path (P402). The permission is
 * checked here; every rule is in `lib/erp/sales-redelivery.ts`.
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
  revalidatePath("/sales/redelivery");
  if (id) revalidatePath(`/sales/redelivery/${id}`);
  // A Delivery Note return_redelivery draws on Open ones.
  revalidatePath("/inventory/delivery-note", "layout");
}

export async function createRedeliveryAction(header: RedeliveryHeaderInput, lines: RedeliveryLineInput[]): Promise<RedeliveryResult> {
  const g = await authorize("SALES_REDELIVERY_CREATE");
  if (!g.ok) return g.denial;
  const result = await createRedelivery(header, lines, g.actor.user.id);
  if (result.ok) revalidate(result.id);
  return result;
}

export async function updateRedeliveryAction(id: number, header: RedeliveryHeaderInput, lines: RedeliveryLineInput[]): Promise<RedeliveryResult> {
  const g = await authorize("SALES_REDELIVERY_EDIT");
  if (!g.ok) return g.denial;
  const result = await updateRedelivery(id, header, lines, g.actor.user.id);
  if (result.ok) revalidate(id);
  return result;
}

export type RedeliveryTransitionActionResult = { ok: true; message: string } | { ok: false; errors: Record<string, string> };

export async function transitionRedeliveryAction(id: number, action: RedeliveryAction, reason?: string): Promise<RedeliveryTransitionActionResult> {
  const transition = REDELIVERY_TRANSITIONS[action];
  if (!transition) return { ok: false, errors: { _form: "Aksi tidak dikenal." } };
  const g = await authorize(transition.permission);
  if (!g.ok) return g.denial;
  try {
    // A Delivery Note still Draft on it would send what Tutup gives up.
    const guard = action === "close" ? liveRedeliveryNoteRefusal : undefined;
    const result = await transitionRedelivery(id, action, g.actor.user.id, reason, guard);
    if (!result.ok) return result;
  } catch (error) {
    return { ok: false, errors: { _form: error instanceof Error ? error.message : "Gagal diproses." } };
  }
  revalidate(id);
  return { ok: true, message: transition.done };
}
