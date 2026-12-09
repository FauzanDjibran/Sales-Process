"use server";

import { revalidatePath } from "next/cache";
import { authorizeAction } from "@/lib/erp/auth";
import { isAccessDenied } from "@/lib/erp/auth-errors";
import { assertUnit, unitIdsOf } from "@/lib/erp/production-access";
import { finishJobOrderLines, postJobOrder, type JobOrderInput, type JobOrderResult } from "@/lib/erp/production-job-order";

/** Mulai Job Order (P283, P374): the permission and the Unit here, the rules in the module. */
export async function postJobOrderAction(input: JobOrderInput): Promise<JobOrderResult> {
  try {
    const actor = await authorizeAction("PRODUCTION_JOB_ORDER_POST");
    if (input.unit_id) await assertUnit(actor, Number(input.unit_id));
    const result = await postJobOrder(input, actor.user.id);
    if (result.ok) {
      revalidatePath("/production/job-order");
      revalidatePath("/production/workspace", "layout");
    }
    return result;
  } catch (error) {
    if (isAccessDenied(error)) return { ok: false, errors: { _form: error.message } };
    throw error;
  }
}

/** Selesai of Job Order lines by the bucket each works (P374): each line moves on alone. */
export async function finishJobOrderAction(bucketIds: number[], date: string): Promise<{ ok: true; message: string } | { ok: false; errors: Record<string, string> }> {
  try {
    const actor = await authorizeAction("PRODUCTION_JOB_ORDER_FINISH");
    const result = await finishJobOrderLines(bucketIds, date, actor.user.id, await unitIdsOf(actor));
    if (!result.ok) return result;
    revalidatePath("/production/job-order", "layout");
    revalidatePath("/production/workspace", "layout");
    return { ok: true, message: `${result.lines} Job Order selesai dikerjakan` };
  } catch (error) {
    if (isAccessDenied(error)) return { ok: false, errors: { _form: error.message } };
    throw error;
  }
}
