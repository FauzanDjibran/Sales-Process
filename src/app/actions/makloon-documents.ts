"use server";

import { revalidatePath } from "next/cache";
import { type Actor } from "@/lib/erp/access";
import { authorizeAction } from "@/lib/erp/auth";
import { isAccessDenied } from "@/lib/erp/auth-errors";
import type { JournalPreviewResult } from "@/lib/erp/journal";
import { assertWarehouse } from "@/lib/erp/warehouse-access";
import { MAKLOON_DOC, type MakloonDocAction, type MakloonDocKind } from "@/lib/erp/makloon-doc-workflow";
import type { DocResult } from "@/lib/erp/makloon-doc";
import { createMakloonReceipt, makloonReceiptWarehouse, transitionMakloonReceipt, updateMakloonReceipt, type MakloonReceiptHeaderInput, type MakloonReceiptLineInput } from "@/lib/erp/makloon-receipt";
import {
  createMakloonIssue,
  makloonIssuePreview,
  makloonIssueWarehouse,
  makloonStockChoices,
  transitionMakloonIssue,
  updateMakloonIssue,
  type MakloonIssueHeaderInput,
  type MakloonIssueRowInput,
  type MakloonStockChoices,
} from "@/lib/erp/makloon-issue";
import {
  createMakloonCostPayment,
  makloonCostPaymentPreview,
  transitionMakloonCostPayment,
  updateMakloonCostPayment,
  type MakloonCostPaymentHeaderInput,
  type MakloonCostPaymentLineInput,
} from "@/lib/erp/makloon-cost-payment";

/**
 * The Makloon documents' write path (Makloon-Plan.md steps 2–4): the
 * permission and, for the two stock documents, the warehouse (OD-9) here;
 * every rule in the modules.
 */

type Denial = { ok: false; errors: Record<string, string> };

async function authorize(code: string, warehouses: (number | null)[] = []): Promise<{ ok: true; actor: Actor } | Denial> {
  try {
    const actor = await authorizeAction(code);
    for (const w of warehouses) if (w != null) await assertWarehouse(actor, w);
    return { ok: true, actor };
  } catch (error) {
    if (isAccessDenied(error)) return { ok: false, errors: { _form: error.message } };
    throw error;
  }
}

const done = (kind: MakloonDocKind, r: DocResult) => {
  if (r.ok) revalidatePath(MAKLOON_DOC[kind].base, "layout");
  return r;
};

// ---------------------------------------------------- Penerimaan Barang Jadi

export async function saveMakloonReceiptAction(id: number | null, header: MakloonReceiptHeaderInput, lines: MakloonReceiptLineInput[]): Promise<DocResult> {
  const k = MAKLOON_DOC.receipt.permissions;
  const g = await authorize(id ? k.edit : k.create, [id ? await makloonReceiptWarehouse(id) : null, Number(header.warehouse_id) || null]);
  if (!g.ok) return g;
  return done("receipt", id ? await updateMakloonReceipt(id, header, lines, g.actor.user.id) : await createMakloonReceipt(header, lines, g.actor.user.id));
}

// ------------------------------------------------------------ Pemakaian Bahan

/** What a warehouse holds under Tersedia; whoever may write a Pemakaian Bahan may read it. */
export async function loadMakloonStockChoicesAction(warehouseId: number, editing: boolean): Promise<{ ok: true; choices: MakloonStockChoices } | Denial> {
  const k = MAKLOON_DOC.issue.permissions;
  const g = await authorize(editing ? k.edit : k.create, [warehouseId]);
  if (!g.ok) return g;
  return { ok: true, choices: await makloonStockChoices(warehouseId) };
}

export async function saveMakloonIssueAction(id: number | null, header: MakloonIssueHeaderInput, rows: MakloonIssueRowInput[]): Promise<DocResult> {
  const k = MAKLOON_DOC.issue.permissions;
  const g = await authorize(id ? k.edit : k.create, [id ? await makloonIssueWarehouse(id) : null, Number(header.warehouse_id) || null]);
  if (!g.ok) return g;
  return done("issue", id ? await updateMakloonIssue(id, header, rows, g.actor.user.id) : await createMakloonIssue(header, rows, g.actor.user.id));
}

// ---------------------------------------------------------- Pengeluaran Biaya

export async function saveMakloonCostPaymentAction(id: number | null, header: MakloonCostPaymentHeaderInput, lines: MakloonCostPaymentLineInput[]): Promise<DocResult> {
  const k = MAKLOON_DOC["cost-payment"].permissions;
  const g = await authorize(id ? k.edit : k.create);
  if (!g.ok) return g;
  return done("cost-payment", id ? await updateMakloonCostPayment(id, header, lines, g.actor.user.id) : await createMakloonCostPayment(header, lines, g.actor.user.id));
}

// ---------------------------------------------------------- steps, all three

const warehouseOf = (kind: MakloonDocKind, id: number) => (kind === "receipt" ? makloonReceiptWarehouse(id) : kind === "issue" ? makloonIssueWarehouse(id) : Promise.resolve(null));

export async function previewMakloonDocAction(kind: MakloonDocKind, id: number): Promise<JournalPreviewResult> {
  const g = await authorize(MAKLOON_DOC[kind].transitions.step.permission, [await warehouseOf(kind, id)]);
  if (!g.ok) return g;
  if (kind === "issue") return makloonIssuePreview(id, g.actor.user.id);
  if (kind === "cost-payment") return makloonCostPaymentPreview(id, g.actor.user.id);
  return { ok: true, lines: [] };
}

export async function transitionMakloonDocAction(kind: MakloonDocKind, id: number, action: MakloonDocAction, reason?: string): Promise<{ ok: true; message: string } | Denial> {
  const t = MAKLOON_DOC[kind]?.transitions[action];
  if (!t) return { ok: false, errors: { _form: "Aksi tidak dikenal." } };
  const g = await authorize(t.permission, [await warehouseOf(kind, id)]);
  if (!g.ok) return g;
  const run = kind === "receipt" ? transitionMakloonReceipt : kind === "issue" ? transitionMakloonIssue : transitionMakloonCostPayment;
  const result = await run(id, action, g.actor.user.id, reason);
  if (!result.ok) return result;
  revalidatePath(MAKLOON_DOC[kind].base, "layout");
  return { ok: true, message: t.done };
}
