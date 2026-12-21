"use server";

import { authorizeAction } from "@/lib/erp/auth";
import { isAccessDenied } from "@/lib/erp/auth-errors";
import { storeImage } from "@/lib/erp/files";

/** Uploads the logo or a signature image (P412); the page saves the returned id with its own Simpan. */
export async function uploadImage(
  formData: FormData
): Promise<{ ok: true; id: number } | { ok: false; error: string }> {
  try {
    const actor = await authorizeAction("COMPANY_PROFILE_EDIT");
    const file = formData.get("file");
    if (!(file instanceof File)) return { ok: false, error: "Pilih gambar dulu." };
    const stored = await storeImage(file, actor.user.id);
    return "error" in stored ? { ok: false, error: stored.error } : { ok: true, id: stored.id };
  } catch (error) {
    if (isAccessDenied(error)) return { ok: false, error: error.message };
    throw error;
  }
}
