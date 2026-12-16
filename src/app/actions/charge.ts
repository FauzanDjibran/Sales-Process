"use server";

import { revalidatePath } from "next/cache";
import { type Actor } from "@/lib/erp/access";
import { authorizeAction } from "@/lib/erp/auth";
import { isAccessDenied } from "@/lib/erp/auth-errors";
import { arChargePreview, createArCharge, transitionArCharge, updateArCharge, type ArChargeInput, type ChargeResult } from "@/lib/erp/ar-charge";
import { apChargePreview, createApCharge, transitionApCharge, updateApCharge, type ApChargeInput } from "@/lib/erp/ap-charge";
import { CHARGE_BASE, CHARGE_TRANSITIONS, type ChargeSide } from "@/lib/erp/charge-shape";
import type { InvoiceAction } from "@/lib/erp/ar-invoice-workflow";
import type { JournalPreviewResult } from "@/lib/erp/journal";

/**
 * Tagihan Lain-lain Penjualan / Pembelian: the write path. The permission is
 * checked here; every rule is in `lib/erp/ar-charge.ts` and `ap-charge.ts`.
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

function revalidate(side: ChargeSide, id?: number) {
  revalidatePath(CHARGE_BASE[side]);
  if (id) revalidatePath(`${CHARGE_BASE[side]}/${id}`);
  revalidatePath("/finance/cash-bank", "layout");
  revalidatePath("/finance/report", "layout");
}

const PREFIX: Record<ChargeSide, string> = { sales: "SALES_CHARGE", purchase: "PURCHASE_CHARGE" };

export async function createSalesChargeAction(input: ArChargeInput): Promise<ChargeResult> {
  const g = await authorize(`${PREFIX.sales}_CREATE`);
  if (!g.ok) return g.denial;
  const r = await createArCharge(input, g.actor.user.id);
  if (r.ok) revalidate("sales", r.id);
  return r;
}

export async function updateSalesChargeAction(id: number, input: ArChargeInput): Promise<ChargeResult> {
  const g = await authorize(`${PREFIX.sales}_EDIT`);
  if (!g.ok) return g.denial;
  const r = await updateArCharge(id, input, g.actor.user.id);
  if (r.ok) revalidate("sales", id);
  return r;
}

export async function createPurchaseChargeAction(input: ApChargeInput): Promise<ChargeResult> {
  const g = await authorize(`${PREFIX.purchase}_CREATE`);
  if (!g.ok) return g.denial;
  const r = await createApCharge(input, g.actor.user.id);
  if (r.ok) revalidate("purchase", r.id);
  return r;
}

export async function updatePurchaseChargeAction(id: number, input: ApChargeInput): Promise<ChargeResult> {
  const g = await authorize(`${PREFIX.purchase}_EDIT`);
  if (!g.ok) return g.denial;
  const r = await updateApCharge(id, input, g.actor.user.id);
  if (r.ok) revalidate("purchase", id);
  return r;
}

/** The journal Posting would write, by a dry run rolled back (P103). */
export async function previewChargePostingAction(side: ChargeSide, id: number): Promise<JournalPreviewResult> {
  const g = await authorize(CHARGE_TRANSITIONS[side].post.permission);
  if (!g.ok) return g.denial;
  return side === "sales" ? arChargePreview(id, g.actor.user.id) : apChargePreview(id, g.actor.user.id);
}

export async function transitionChargeAction(
  side: ChargeSide,
  id: number,
  action: InvoiceAction,
  reason?: string
): Promise<{ ok: true; message: string } | { ok: false; errors: Record<string, string> }> {
  const t = CHARGE_TRANSITIONS[side]?.[action];
  if (!t) return { ok: false, errors: { _form: "Aksi tidak dikenal." } };
  const g = await authorize(t.permission);
  if (!g.ok) return g.denial;
  try {
    const r = side === "sales" ? await transitionArCharge(id, action, g.actor.user.id, reason) : await transitionApCharge(id, action, g.actor.user.id, reason);
    if (!r.ok) return r;
  } catch (error) {
    return { ok: false, errors: { _form: error instanceof Error ? error.message : "Gagal diproses." } };
  }
  revalidate(side, id);
  return { ok: true, message: t.done };
}
