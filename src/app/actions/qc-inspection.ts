"use server";

import { revalidatePath } from "next/cache";
import { type Actor } from "@/lib/erp/access";
import { authorizeAction } from "@/lib/erp/auth";
import { isAccessDenied } from "@/lib/erp/auth-errors";
import { assertWarehouse } from "@/lib/erp/warehouse-access";
import {
  createQcInspection,
  qcInspectionWarehouse,
  qcStockChoices,
  transitionQcInspection,
  updateQcInspection,
  type QcInspectionHeaderInput,
  type QcInspectionLineInput,
  type QcInspectionResult,
  type QcStockChoices,
} from "@/lib/erp/qc-inspection";
import { QC_INSPECTION_TRANSITIONS, type QcInspectionAction } from "@/lib/erp/qc-inspection-workflow";

/** QC Inspection's write path (P391): the permission and the warehouse (OD-9) here, every rule in the module. */

type Denial = { ok: false; errors: Record<string, string> };

async function authorize(code: string, warehouses: (number | null)[]): Promise<{ ok: true; actor: Actor } | Denial> {
  try {
    const actor = await authorizeAction(code);
    for (const w of warehouses) if (w != null) await assertWarehouse(actor, w);
    return { ok: true, actor };
  } catch (error) {
    if (isAccessDenied(error)) return { ok: false, errors: { _form: error.message } };
    throw error;
  }
}

/** What a warehouse holds now (qty > 0); whoever may write an inspection may read it. */
export async function loadQcStockChoicesAction(warehouseId: number, editing: boolean): Promise<{ ok: true; choices: QcStockChoices } | Denial> {
  const g = await authorize(editing ? "QC_INSPECTION_EDIT" : "QC_INSPECTION_CREATE", [warehouseId]);
  if (!g.ok) return g;
  return { ok: true, choices: await qcStockChoices(warehouseId) };
}

export async function createQcInspectionAction(header: QcInspectionHeaderInput, lines: QcInspectionLineInput[]): Promise<QcInspectionResult> {
  const g = await authorize("QC_INSPECTION_CREATE", [Number(header.warehouse_id) || null]);
  if (!g.ok) return g;
  const result = await createQcInspection(header, lines, g.actor.user.id);
  if (result.ok) revalidatePath("/inventory/qc-inspection");
  return result;
}

export async function updateQcInspectionAction(id: number, header: QcInspectionHeaderInput, lines: QcInspectionLineInput[]): Promise<QcInspectionResult> {
  const g = await authorize("QC_INSPECTION_EDIT", [await qcInspectionWarehouse(id), Number(header.warehouse_id) || null]);
  if (!g.ok) return g;
  const result = await updateQcInspection(id, header, lines, g.actor.user.id);
  if (result.ok) revalidatePath("/inventory/qc-inspection", "layout");
  return result;
}

export async function transitionQcInspectionAction(id: number, action: QcInspectionAction, reason?: string): Promise<{ ok: true; message: string } | Denial> {
  const t = QC_INSPECTION_TRANSITIONS[action];
  if (!t) return { ok: false, errors: { _form: "Aksi tidak dikenal." } };
  const g = await authorize(t.permission, [await qcInspectionWarehouse(id)]);
  if (!g.ok) return g;
  const result = await transitionQcInspection(id, action, g.actor.user.id, reason);
  if (!result.ok) return result;
  revalidatePath("/inventory/qc-inspection", "layout");
  return { ok: true, message: t.done };
}
