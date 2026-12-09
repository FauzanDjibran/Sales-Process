"use server";

import { revalidatePath } from "next/cache";
import { type Actor } from "@/lib/erp/access";
import { authorizeAction } from "@/lib/erp/auth";
import { assertUnit } from "@/lib/erp/production-access";
import { isAccessDenied } from "@/lib/erp/auth-errors";
import type { ProdDocAction, ProdDocWorkflow } from "@/lib/erp/production-doc-workflow";
import { GRADING_PATH, GRADING_WORKFLOW, MIXING_PATH, MIXING_WORKFLOW, PACKING_PATH, PACKING_WORKFLOW, QC_CHECK_PATH, QC_CHECK_WORKFLOW, ASSIGN_PATH, ASSIGN_WORKFLOW } from "@/lib/erp/production-execution-workflow";
import { createMixing, mixingUnitId, transitionMixing, updateMixing, type MixingInput, type MixingResult } from "@/lib/erp/production-mixing";
import { createPacking, packingUnitId, transitionPacking, updatePacking, type PackingInput, type PackingResult } from "@/lib/erp/production-packing";
import { createGrading, gradingUnitId, transitionGrading, updateGrading, type GradingInput, type GradingResult } from "@/lib/erp/production-grading";
import { createQcCheck, qcCheckUnitId, transitionQcCheck, updateQcCheck, type QcInput, type QcResult } from "@/lib/erp/production-qc";
import { createAssign, transitionAssign, assignUnitId, updateAssign, type AssignInput, type AssignResult } from "@/lib/erp/production-assign";

/**
 * The write paths of the documents of work at a Unit. The permission is checked
 * here; every rule is in their modules, where the tests can reach them.
 */

type Guard = { ok: true; actor: Actor } | { ok: false; denial: { ok: false; errors: Record<string, string> } };

/**
 * The permission, then the Units the call touches (P260): the one a document is
 * at and the one a form sends, so a changed id or Unit does not reach another
 * Unit's goods.
 */
async function authorize(code: string, units: () => Promise<(number | null | undefined)[]> = async () => []): Promise<Guard> {
  try {
    const actor = await authorizeAction(code);
    // A Unit not chosen yet, or a document not found, is the module's to refuse.
    for (const unitId of await units()) if (unitId != null) await assertUnit(actor, unitId);
    return { ok: true, actor };
  } catch (error) {
    if (isAccessDenied(error)) return { ok: false, denial: { ok: false, errors: { _form: error.message } } };
    throw error;
  }
}

function revalidate(path: string, id?: number) {
  revalidatePath(path);
  if (id) revalidatePath(`${path}/${id}`);
}

export type ExecutionRunResult = { ok: true; message: string } | { ok: false; errors: Record<string, string> };

async function finish(
  workflow: ProdDocWorkflow,
  id: number,
  action: ProdDocAction,
  run: () => Promise<{ ok: true } | { ok: false; errors: Record<string, string> } | { ok: true; journal?: unknown }>
): Promise<ExecutionRunResult> {
  try {
    const result = await run();
    if (!result.ok) return result;
  } catch (error) {
    return { ok: false, errors: { _form: error instanceof Error ? error.message : "Gagal diproses." } };
  }
  revalidate(workflow.path, id);
  return { ok: true, message: workflow.transitions[action].done };
}

// ---------------------------------------------------------------- grading

export async function saveGradingAction(id: number | null, input: GradingInput): Promise<GradingResult> {
  const g = await authorize(id ? "PRODUCTION_GRADING_EDIT" : "PRODUCTION_GRADING_CREATE", async () => [...(id ? [await gradingUnitId(id)] : []), Number(input.unit_id) || null]);
  if (!g.ok) return g.denial;
  const result = id ? await updateGrading(id, input, g.actor.user.id) : await createGrading(input, g.actor.user.id);
  if (result.ok) revalidate(GRADING_PATH, result.id);
  return result;
}

export async function transitionGradingAction(id: number, action: ProdDocAction, reason: string): Promise<ExecutionRunResult> {
  const g = await authorize(GRADING_WORKFLOW.transitions[action].permission, async () => [await gradingUnitId(id)]);
  if (!g.ok) return g.denial;
  return finish(GRADING_WORKFLOW, id, action, () => transitionGrading(id, action, g.actor.user.id, reason));
}


// ------------------------------------------------------------------- work

export async function saveAssignAction(id: number | null, input: AssignInput): Promise<AssignResult> {
  const g = await authorize(id ? "PRODUCTION_ASSIGN_EDIT" : "PRODUCTION_ASSIGN_CREATE", async () => [...(id ? [await assignUnitId(id)] : []), Number(input.unit_id) || null]);
  if (!g.ok) return g.denial;
  const result = id ? await updateAssign(id, input, g.actor.user.id) : await createAssign(input, g.actor.user.id);
  if (result.ok) revalidate(ASSIGN_PATH, result.id);
  return result;
}

export async function transitionAssignAction(id: number, action: ProdDocAction, reason: string): Promise<ExecutionRunResult> {
  const g = await authorize(ASSIGN_WORKFLOW.transitions[action].permission, async () => [await assignUnitId(id)]);
  if (!g.ok) return g.denial;
  return finish(ASSIGN_WORKFLOW, id, action, () => transitionAssign(id, action, g.actor.user.id, reason));
}


// --------------------------------------------------------------------- qc

export async function saveQcCheckAction(id: number | null, input: QcInput): Promise<QcResult> {
  const g = await authorize(id ? "PRODUCTION_QC_EDIT" : "PRODUCTION_QC_CREATE", async () => [...(id ? [await qcCheckUnitId(id)] : []), Number(input.unit_id) || null]);
  if (!g.ok) return g.denial;
  const result = id ? await updateQcCheck(id, input, g.actor.user.id) : await createQcCheck(input, g.actor.user.id);
  if (result.ok) revalidate(QC_CHECK_PATH, result.id);
  return result;
}

export async function transitionQcCheckAction(id: number, action: ProdDocAction, reason: string): Promise<ExecutionRunResult> {
  const g = await authorize(QC_CHECK_WORKFLOW.transitions[action].permission, async () => [await qcCheckUnitId(id)]);
  if (!g.ok) return g.denial;
  return finish(QC_CHECK_WORKFLOW, id, action, () => transitionQcCheck(id, action, g.actor.user.id, reason));
}

// ----------------------------------------------------------------- mixing

export async function saveMixingAction(id: number | null, input: MixingInput): Promise<MixingResult> {
  const g = await authorize(id ? "PRODUCTION_MIXING_EDIT" : "PRODUCTION_MIXING_CREATE", async () => [...(id ? [await mixingUnitId(id)] : []), Number(input.unit_id) || null]);
  if (!g.ok) return g.denial;
  const result = id ? await updateMixing(id, input, g.actor.user.id) : await createMixing(input, g.actor.user.id);
  if (result.ok) revalidate(MIXING_PATH, result.id);
  return result;
}

export async function transitionMixingAction(id: number, action: ProdDocAction, reason: string): Promise<ExecutionRunResult> {
  const g = await authorize(MIXING_WORKFLOW.transitions[action].permission, async () => [await mixingUnitId(id)]);
  if (!g.ok) return g.denial;
  return finish(MIXING_WORKFLOW, id, action, () => transitionMixing(id, action, g.actor.user.id, reason));
}

// ----------------------------------------------------------------- packing

export async function savePackingAction(id: number | null, input: PackingInput): Promise<PackingResult> {
  const g = await authorize(id ? "PRODUCTION_PACKING_EDIT" : "PRODUCTION_PACKING_CREATE", async () => [...(id ? [await packingUnitId(id)] : []), Number(input.unit_id) || null]);
  if (!g.ok) return g.denial;
  const result = id ? await updatePacking(id, input, g.actor.user.id) : await createPacking(input, g.actor.user.id);
  if (result.ok) revalidate(PACKING_PATH, result.id);
  return result;
}

export async function transitionPackingAction(id: number, action: ProdDocAction, reason: string): Promise<ExecutionRunResult> {
  const g = await authorize(PACKING_WORKFLOW.transitions[action].permission, async () => [await packingUnitId(id)]);
  if (!g.ok) return g.denial;
  return finish(PACKING_WORKFLOW, id, action, () => transitionPacking(id, action, g.actor.user.id, reason));
}
