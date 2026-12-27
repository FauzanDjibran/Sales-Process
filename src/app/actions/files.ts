"use server";

import { authorizeAction } from "@/lib/erp/auth";
import { isAccessDenied } from "@/lib/erp/auth-errors";
import { revalidatePath } from "next/cache";
import { storeImage } from "@/lib/erp/files";
import { saveSigners, type SignerInput } from "@/lib/erp/signers";
import { saveDocSignatures, type DocSignatureRow } from "@/lib/erp/doc-signatures";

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

/** Saves the signer list of the Profil Perusahaan page (P412). */
export async function saveSignersAction(
  list: SignerInput[]
): Promise<{ ok: true } | { ok: false; errors: Record<string, string> }> {
  try {
    const actor = await authorizeAction("COMPANY_PROFILE_EDIT");
    const result = await saveSigners(Array.isArray(list) ? list : [], actor.user.id);
    if (result.ok) {
      revalidatePath("/settings/company");
      revalidatePath("/settings/document-signature");
    }
    return result;
  } catch (error) {
    if (isAccessDenied(error)) return { ok: false, errors: { _form: error.message } };
    throw error;
  }
}

/** Saves who signs each document type's printout (P412). */
export async function saveDocSignaturesAction(
  map: Record<number, DocSignatureRow[]>
): Promise<{ ok: true; changed: number } | { ok: false; errors: Record<string, string> }> {
  try {
    const actor = await authorizeAction("DOCUMENT_SIGNATURE_EDIT");
    const result = await saveDocSignatures(map && typeof map === "object" ? map : {}, actor.user.id);
    if (result.ok) revalidatePath("/settings/document-signature");
    return result;
  } catch (error) {
    if (isAccessDenied(error)) return { ok: false, errors: { _form: error.message } };
    throw error;
  }
}
