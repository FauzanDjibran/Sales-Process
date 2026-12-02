import { SystemDefaultForm } from "@/components/settings/system-default-form";
import { actorCan } from "@/lib/erp/access";
import { requirePermission } from "@/lib/erp/auth";
import { settingOptions, systemDefaults } from "@/lib/erp/system-settings";

export const dynamic = "force-dynamic";

/**
 * Tanda Tangan Dokumen (P362) — who signs each printed document, a section per
 * document as Account Mapping has a section per posting. The slots are fixed
 * by each document's format (`DOCUMENT_SIGNATURES`); this page only names the
 * people in them.
 */
export default async function DocumentSignaturePage() {
  await requirePermission("MENU_DOCUMENT_SIGNATURE_ACCESS", "/settings/document-signature");
  const actor = await requirePermission("DOCUMENT_SIGNATURE_VIEW", "/settings/document-signature");
  const values = await systemDefaults();
  return (
    <SystemDefaultForm
      page="signature"
      values={values}
      options={await settingOptions(values)}
      canEdit={actorCan(actor, "DOCUMENT_SIGNATURE_EDIT")}
    />
  );
}
