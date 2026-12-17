"use server";

import { revalidatePath } from "next/cache";
import { authorizeAction } from "@/lib/erp/auth";
import { isAccessDenied } from "@/lib/erp/auth-errors";
import type { JournalPreviewResult } from "@/lib/erp/journal";
import { makloonClosePreview, runMakloonClose } from "@/lib/erp/makloon-close";

/** Penutupan HPP Makloon (Makloon-Plan.md step 5): its preview and its run, both under MAKLOON_CLOSE_RUN. */

type Denial = { ok: false; errors: Record<string, string> };
type Typed = Record<number, string | number | null>;

async function authorize(): Promise<number | Denial> {
  try {
    return (await authorizeAction("MAKLOON_CLOSE_RUN")).user.id;
  } catch (error) {
    if (isAccessDenied(error)) return { ok: false, errors: { _form: error.message } };
    throw error;
  }
}

export async function previewMakloonCloseAction(periodId: number, typed: Typed): Promise<JournalPreviewResult> {
  const a = await authorize();
  if (typeof a !== "number") return a;
  return makloonClosePreview(periodId, typed, a);
}

export async function runMakloonCloseAction(periodId: number, typed: Typed, note: string): Promise<{ ok: true } | Denial> {
  const a = await authorize();
  if (typeof a !== "number") return a;
  const r = await runMakloonClose(periodId, typed, note, a);
  if (!r.ok) return r;
  revalidatePath("/makloon/close", "layout");
  return { ok: true };
}
