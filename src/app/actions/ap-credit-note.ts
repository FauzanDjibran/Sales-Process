"use server";

import { revalidatePath } from "next/cache";
import { type Actor } from "@/lib/erp/access";
import { authorizeAction } from "@/lib/erp/auth";
import { isAccessDenied } from "@/lib/erp/auth-errors";
import {
  createPurchaseCreditNote,
  purchaseCreditNotePreview,
  transitionPurchaseCreditNote,
  updatePurchaseCreditNote,
  type PurchaseCreditNoteHeaderInput,
  type PurchaseCreditNoteLineInput,
  type PurchaseCreditNoteResult,
} from "@/lib/erp/ap-credit-note";
import { PURCHASE_CREDIT_NOTE_TRANSITIONS, type CreditNoteAction } from "@/lib/erp/ap-credit-note-workflow";
import type { JournalPreviewResult } from "@/lib/erp/journal";

/**
 * The Credit Note Pembelian's write path (P393). The permission is checked
 * here; every rule is in `lib/erp/ap-credit-note.ts`, where the tests reach it.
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
  revalidatePath("/finance/invoice/purchase-credit-note");
  if (id) revalidatePath(`/finance/invoice/purchase-credit-note/${id}`);
  // Posting lowers what a Pengeluaran and the Hutang reports read.
  revalidatePath("/finance/invoice/purchase", "layout");
}

export async function createPurchaseCreditNoteAction(header: PurchaseCreditNoteHeaderInput, lines: PurchaseCreditNoteLineInput[]): Promise<PurchaseCreditNoteResult> {
  const g = await authorize("PURCHASE_CREDIT_NOTE_CREATE");
  if (!g.ok) return g.denial;
  const result = await createPurchaseCreditNote(header, lines, g.actor.user.id);
  if (result.ok) revalidate(result.id);
  return result;
}

export async function updatePurchaseCreditNoteAction(id: number, header: PurchaseCreditNoteHeaderInput, lines: PurchaseCreditNoteLineInput[]): Promise<PurchaseCreditNoteResult> {
  const g = await authorize("PURCHASE_CREDIT_NOTE_EDIT");
  if (!g.ok) return g.denial;
  const result = await updatePurchaseCreditNote(id, header, lines, g.actor.user.id);
  if (result.ok) revalidate(id);
  return result;
}

export async function previewPurchaseCreditNotePostingAction(id: number): Promise<JournalPreviewResult> {
  const g = await authorize("PURCHASE_CREDIT_NOTE_POST");
  if (!g.ok) return g.denial;
  return purchaseCreditNotePreview(id, g.actor.user.id);
}

export async function transitionPurchaseCreditNoteAction(
  id: number,
  action: CreditNoteAction,
  reason?: string
): Promise<{ ok: true; message: string } | { ok: false; errors: Record<string, string> }> {
  const transition = PURCHASE_CREDIT_NOTE_TRANSITIONS[action];
  if (!transition) return { ok: false, errors: { _form: "Aksi tidak dikenal." } };
  const g = await authorize(transition.permission);
  if (!g.ok) return g.denial;
  try {
    const result = await transitionPurchaseCreditNote(id, action, g.actor.user.id, reason);
    if (!result.ok) return result;
  } catch (error) {
    return { ok: false, errors: { _form: error instanceof Error ? error.message : "Gagal diproses." } };
  }
  revalidate(id);
  return { ok: true, message: transition.done };
}
