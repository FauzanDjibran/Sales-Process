"use server";

import { revalidatePath } from "next/cache";
import { type Actor } from "@/lib/erp/access";
import { authorizeAction } from "@/lib/erp/auth";
import { isAccessDenied } from "@/lib/erp/auth-errors";
import type { JournalPreviewResult } from "@/lib/erp/journal";
import {
  createStockRevaluation,
  stockRevaluationPreview,
  transitionStockRevaluation,
  updateStockRevaluation,
  type StockRevaluationHeaderInput,
  type StockRevaluationLineInput,
  type StockRevaluationResult,
} from "@/lib/erp/stock-revaluation";
import { STOCK_REVALUATION_TRANSITIONS, type StockRevaluationAction } from "@/lib/erp/stock-revaluation-workflow";

/** The Stock Revaluation's write path (P356): the permission here, every rule in the module. Not narrowed to warehouses: a pool is per item, company-wide. */

type Denial = { ok: false; errors: Record<string, string> };

async function authorize(code: string): Promise<{ ok: true; actor: Actor } | Denial> {
  try {
    return { ok: true, actor: await authorizeAction(code) };
  } catch (error) {
    if (isAccessDenied(error)) return { ok: false, errors: { _form: error.message } };
    throw error;
  }
}

export async function createStockRevaluationAction(header: StockRevaluationHeaderInput, lines: StockRevaluationLineInput[]): Promise<StockRevaluationResult> {
  const g = await authorize("STOCK_REVALUATION_CREATE");
  if (!g.ok) return g;
  const result = await createStockRevaluation(header, lines, g.actor.user.id);
  if (result.ok) revalidatePath("/inventory/stock-revaluation");
  return result;
}

export async function updateStockRevaluationAction(id: number, header: StockRevaluationHeaderInput, lines: StockRevaluationLineInput[]): Promise<StockRevaluationResult> {
  const g = await authorize("STOCK_REVALUATION_EDIT");
  if (!g.ok) return g;
  const result = await updateStockRevaluation(id, header, lines, g.actor.user.id);
  if (result.ok) revalidatePath("/inventory/stock-revaluation", "layout");
  return result;
}

export async function previewStockRevaluationAction(id: number): Promise<JournalPreviewResult> {
  const g = await authorize("STOCK_REVALUATION_POST");
  if (!g.ok) return g;
  return stockRevaluationPreview(id, g.actor.user.id);
}

export async function transitionStockRevaluationAction(id: number, action: StockRevaluationAction, reason?: string): Promise<{ ok: true; message: string } | Denial> {
  const t = STOCK_REVALUATION_TRANSITIONS[action];
  if (!t) return { ok: false, errors: { _form: "Aksi tidak dikenal." } };
  const g = await authorize(t.permission);
  if (!g.ok) return g;
  const result = await transitionStockRevaluation(id, action, g.actor.user.id, reason);
  if (!result.ok) return result;
  revalidatePath("/inventory/stock-revaluation", "layout");
  return { ok: true, message: t.done };
}
