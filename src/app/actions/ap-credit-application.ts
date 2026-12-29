"use server";

import { revalidatePath } from "next/cache";
import { type Actor } from "@/lib/erp/access";
import { authorizeAction } from "@/lib/erp/auth";
import { isAccessDenied } from "@/lib/erp/auth-errors";
import {
  createPurchaseCreditApplication,
  purchaseCreditApplicationPreview,
  transitionPurchaseCreditApplication,
  updatePurchaseCreditApplication,
  type CreditApplicationHeaderInput,
  type CreditApplicationLineInput,
  type CreditApplicationResult,
} from "@/lib/erp/ap-credit-application";
import { PURCHASE_CREDIT_APPLICATION_TRANSITIONS, type CreditApplicationAction } from "@/lib/erp/ar-credit-application-workflow";
import { draftRefundsByPurchaseCreditNotes } from "@/lib/erp/cash-bank-tx";
import type { JournalPreviewResult } from "@/lib/erp/journal";

/**
 * The Penerapan Kredit Pembelian's write path (P432). The permission is checked
 * here; every rule is in `lib/erp/ap-credit-application.ts`, where the tests reach it.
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
  revalidatePath("/finance/invoice/purchase-credit-application");
  if (id) revalidatePath(`/finance/invoice/purchase-credit-application/${id}`);
  // Posting lowers the Invoice's item and the credit left, which their pages read.
  revalidatePath("/finance/invoice/purchase", "layout");
  revalidatePath("/finance/invoice/purchase-credit-note", "layout");
}

export async function createPurchaseCreditApplicationAction(header: CreditApplicationHeaderInput, lines: CreditApplicationLineInput[]): Promise<CreditApplicationResult> {
  const g = await authorize("PURCHASE_CREDIT_APPLICATION_CREATE");
  if (!g.ok) return g.denial;
  const result = await createPurchaseCreditApplication(header, lines, g.actor.user.id, draftRefundsByPurchaseCreditNotes);
  if (result.ok) revalidate(result.id);
  return result;
}

export async function updatePurchaseCreditApplicationAction(id: number, header: CreditApplicationHeaderInput, lines: CreditApplicationLineInput[]): Promise<CreditApplicationResult> {
  const g = await authorize("PURCHASE_CREDIT_APPLICATION_EDIT");
  if (!g.ok) return g.denial;
  const result = await updatePurchaseCreditApplication(id, header, lines, g.actor.user.id, draftRefundsByPurchaseCreditNotes);
  if (result.ok) revalidate(id);
  return result;
}

export async function previewPurchaseCreditApplicationPostingAction(id: number): Promise<JournalPreviewResult> {
  const g = await authorize("PURCHASE_CREDIT_APPLICATION_POST");
  if (!g.ok) return g.denial;
  return purchaseCreditApplicationPreview(id, g.actor.user.id, draftRefundsByPurchaseCreditNotes);
}

export async function transitionPurchaseCreditApplicationAction(
  id: number,
  action: CreditApplicationAction,
  reason?: string
): Promise<{ ok: true; message: string } | { ok: false; errors: Record<string, string> }> {
  const transition = PURCHASE_CREDIT_APPLICATION_TRANSITIONS[action];
  if (!transition) return { ok: false, errors: { _form: "Aksi tidak dikenal." } };
  const g = await authorize(transition.permission);
  if (!g.ok) return g.denial;
  try {
    const result = await transitionPurchaseCreditApplication(id, action, g.actor.user.id, reason, { refundHolds: draftRefundsByPurchaseCreditNotes });
    if (!result.ok) return result;
  } catch (error) {
    return { ok: false, errors: { _form: error instanceof Error ? error.message : "Gagal diproses." } };
  }
  revalidate(id);
  return { ok: true, message: transition.done };
}
