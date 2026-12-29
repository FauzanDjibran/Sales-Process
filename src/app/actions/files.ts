"use server";

import { authorizeAction } from "@/lib/erp/auth";
import { isAccessDenied } from "@/lib/erp/auth-errors";
import { revalidatePath } from "next/cache";
import { storeImage } from "@/lib/erp/files";
import { saveDocSlots, type SlotInput } from "@/lib/erp/doc-signatures";

async function upload(caller: ReturnType<typeof authorizeAction>, formData: FormData): Promise<{ ok: true; id: number } | { ok: false; error: string }> {
  try {
    const actor = await caller;
    const file = formData.get("file");
    if (!(file instanceof File)) return { ok: false, error: "Gambar belum dipilih." };
    const stored = await storeImage(file, actor.user.id);
    return "error" in stored ? { ok: false, error: stored.error } : { ok: true, id: stored.id };
  } catch (error) {
    if (isAccessDenied(error)) return { ok: false, error: error.message };
    throw error;
  }
}

/** Uploads the logo (P412); the page saves the returned id with its own Simpan. */
export async function uploadImage(formData: FormData) {
  return upload(authorizeAction("COMPANY_PROFILE_EDIT"), formData);
}

/** Uploads a signature image (P412); Tanda Tangan Dokumen saves the returned id with its Simpan. */
export async function uploadSignatureImage(formData: FormData) {
  return upload(authorizeAction("DOCUMENT_SIGNATURE_EDIT"), formData);
}

/** Saves the names and images of the signature slots (P412). */
export async function saveDocSlotsAction(
  list: SlotInput[]
): Promise<{ ok: true; changed: number } | { ok: false; errors: Record<string, string> }> {
  try {
    const actor = await authorizeAction("DOCUMENT_SIGNATURE_EDIT");
    const result = await saveDocSlots(Array.isArray(list) ? list : [], actor.user.id);
    if (result.ok) revalidatePath("/settings/document-signature");
    return result;
  } catch (error) {
    if (isAccessDenied(error)) return { ok: false, errors: { _form: error.message } };
    throw error;
  }
}
