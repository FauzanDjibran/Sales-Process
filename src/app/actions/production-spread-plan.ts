"use server";

import { revalidatePath } from "next/cache";
import { type Actor } from "@/lib/erp/access";
import { authorizeAction } from "@/lib/erp/auth";
import { isAccessDenied } from "@/lib/erp/auth-errors";
import { assertUnit } from "@/lib/erp/production-access";
import {
  addSpreadOrders,
  cancelSpreadPlan,
  closeSpreadOrder,
  createSpreadPlan,
  releaseSpreadPlan,
  saveSpreadAnalysis,
  spreadOrderUnit,
  spreadPlanUnit,
  updateSpreadPlan,
  type SpreadOrderInput,
  type SpreadPlanInput,
  type SpreadPlanResult,
} from "@/lib/erp/production-spread-plan";
import { SPREAD_PLAN_PATH } from "@/lib/erp/production-spread-plan-shape";

/** Planning Penyebaran (P437): the permission and the Unit are checked here, every rule in the module. */

type Guard = { ok: true; actor: Actor } | { ok: false; denial: { ok: false; errors: Record<string, string> } };

async function authorize(code: string, units: () => Promise<(number | null)[]>): Promise<Guard> {
  try {
    const actor = await authorizeAction(code);
    for (const unitId of await units()) if (unitId != null) await assertUnit(actor, unitId);
    return { ok: true, actor };
  } catch (error) {
    if (isAccessDenied(error)) return { ok: false, denial: { ok: false, errors: { _form: error.message } } };
    throw error;
  }
}

function finish(result: SpreadPlanResult): SpreadPlanResult {
  if (result.ok) revalidatePath(SPREAD_PLAN_PATH, "layout");
  return result;
}

const unitOf = (input: SpreadPlanInput) => Number(input.from_unit_id) || null;

export async function createSpreadPlanAction(input: SpreadPlanInput): Promise<SpreadPlanResult> {
  const g = await authorize("SPREAD_PLAN_CREATE", async () => [unitOf(input)]);
  if (!g.ok) return g.denial;
  return finish(await createSpreadPlan(input, g.actor.user.id));
}

export async function updateSpreadPlanAction(id: number, input: SpreadPlanInput): Promise<SpreadPlanResult> {
  const g = await authorize("SPREAD_PLAN_EDIT", async () => [await spreadPlanUnit(id), unitOf(input)]);
  if (!g.ok) return g.denial;
  return finish(await updateSpreadPlan(id, input, g.actor.user.id));
}

export async function releaseSpreadPlanAction(id: number): Promise<SpreadPlanResult> {
  const g = await authorize("SPREAD_PLAN_RELEASE", async () => [await spreadPlanUnit(id)]);
  if (!g.ok) return g.denial;
  return finish(await releaseSpreadPlan(id, g.actor.user.id));
}

export async function cancelSpreadPlanAction(id: number, reason: string): Promise<SpreadPlanResult> {
  const g = await authorize("SPREAD_PLAN_EDIT", async () => [await spreadPlanUnit(id)]);
  if (!g.ok) return g.denial;
  return finish(await cancelSpreadPlan(id, reason, g.actor.user.id));
}

export async function addSpreadOrdersAction(id: number, orders: SpreadOrderInput[]): Promise<SpreadPlanResult> {
  const g = await authorize("SPREAD_PLAN_RELEASE", async () => [await spreadPlanUnit(id)]);
  if (!g.ok) return g.denial;
  return finish(await addSpreadOrders(id, orders, g.actor.user.id));
}

export async function closeSpreadOrderAction(orderId: number, reason: string): Promise<SpreadPlanResult> {
  const g = await authorize("SPREAD_PLAN_CLOSE", async () => [await spreadOrderUnit(orderId)]);
  if (!g.ok) return g.denial;
  return finish(await closeSpreadOrder(orderId, reason, g.actor.user.id));
}

export async function saveSpreadAnalysisAction(orderId: number, analysis: string, solution: string): Promise<SpreadPlanResult> {
  const g = await authorize("SPREAD_PLAN_EDIT", async () => [await spreadOrderUnit(orderId)]);
  if (!g.ok) return g.denial;
  return finish(await saveSpreadAnalysis(orderId, analysis, solution, g.actor.user.id));
}
