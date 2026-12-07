"use server";

import { revalidatePath } from "next/cache";
import { authorizeAction } from "@/lib/erp/auth";
import { isAccessDenied } from "@/lib/erp/auth-errors";
import { assertUnit, unitIdsOf } from "@/lib/erp/production-access";
import { closeWork, startWork, type WorkInput, type WorkResult } from "@/lib/erp/production-work";

/**
 * Mulai and Selesai of Cabut (P282, P371). The permission and the Unit
 * are checked here; every rule is in the module, where the tests reach it.
 */

const denied = (error: unknown) => {
  if (isAccessDenied(error)) return { ok: false as const, errors: { _form: error.message } };
  throw error;
};

export async function startWorkAction(input: WorkInput): Promise<WorkResult> {
  try {
    const actor = await authorizeAction("PRODUCTION_WORK_START");
    if (input.unit_id) await assertUnit(actor, Number(input.unit_id));
    const result = await startWork(input, actor.user.id);
    if (result.ok) {
      revalidatePath("/production/work");
      revalidatePath("/production/workspace", "layout");
    }
    return result;
  } catch (error) {
    return denied(error);
  }
}

export async function closeWorkAction(bucketIds: number[], how: "finish", date: string): Promise<{ ok: true; message: string } | { ok: false; errors: Record<string, string> }> {
  try {
    const actor = await authorizeAction("PRODUCTION_WORK_FINISH");
    const result = await closeWork(bucketIds, how, date, actor.user.id, await unitIdsOf(actor));
    if (!result.ok) return result;
    revalidatePath("/production/work");
    revalidatePath("/production/workspace", "layout");
    return { ok: true, message: `${result.lines} No. Stok selesai dikerjakan` };
  } catch (error) {
    return denied(error);
  }
}
