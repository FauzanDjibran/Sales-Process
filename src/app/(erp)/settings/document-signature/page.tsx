import { DocumentSignatureForm } from "@/components/settings/document-signature-form";
import { actorCan } from "@/lib/erp/access";
import { requirePermission } from "@/lib/erp/auth";
import { allDocSignatures, docTypeOptions, signerOptions } from "@/lib/erp/doc-signatures";

export const dynamic = "force-dynamic";

/**
 * Tanda Tangan Dokumen (P362, P412) — for each document type, the ordered
 * signature rows a printout shows: a free label and one of the signers listed
 * in Profil Perusahaan. Nothing is fixed by the application.
 */
export default async function DocumentSignaturePage() {
  await requirePermission("MENU_DOCUMENT_SIGNATURE_ACCESS", "/settings/document-signature");
  const actor = await requirePermission("DOCUMENT_SIGNATURE_VIEW", "/settings/document-signature");
  const [docTypes, signers, rows] = await Promise.all([docTypeOptions(), signerOptions(), allDocSignatures()]);
  return (
    <DocumentSignatureForm
      docTypes={docTypes}
      signers={signers}
      initial={rows}
      canEdit={actorCan(actor, "DOCUMENT_SIGNATURE_EDIT")}
    />
  );
}
