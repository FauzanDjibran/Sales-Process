import { DocumentSignatureForm } from "@/components/settings/document-signature-form";
import { actorCan } from "@/lib/erp/access";
import { requirePermission } from "@/lib/erp/auth";
import { allDocSlots } from "@/lib/erp/doc-signatures";

export const dynamic = "force-dynamic";

/**
 * Tanda Tangan Dokumen (P362, P412) — each printed document comes with its
 * signature slots (key and label are data); the user only fills in the name
 * and, if wanted, the signature image.
 */
export default async function DocumentSignaturePage() {
  await requirePermission("MENU_DOCUMENT_SIGNATURE_ACCESS", "/settings/document-signature");
  const actor = await requirePermission("DOCUMENT_SIGNATURE_VIEW", "/settings/document-signature");
  return <DocumentSignatureForm docs={await allDocSlots()} canEdit={actorCan(actor, "DOCUMENT_SIGNATURE_EDIT")} />;
}
