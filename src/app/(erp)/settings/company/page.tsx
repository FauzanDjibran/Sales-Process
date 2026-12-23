import { SystemDefaultForm } from "@/components/settings/system-default-form";
import { actorCan } from "@/lib/erp/access";
import { requirePermission } from "@/lib/erp/auth";
import { villageRegion } from "@/lib/erp/partner";
import { listSigners } from "@/lib/erp/signers";
import { settingOptions, systemDefaults } from "@/lib/erp/system-settings";

export const dynamic = "force-dynamic";

/**
 * Profil Perusahaan (P28, P362) — the seller's identity printed on every
 * document: one page, read then Ubah, like System Default. There is still no
 * company table (P9): one installation is one company, so its profile is a
 * handful of settings.
 */
export default async function CompanyProfilePage() {
  await requirePermission("MENU_COMPANY_PROFILE_ACCESS", "/settings/company");
  const actor = await requirePermission("COMPANY_PROFILE_VIEW", "/settings/company");
  const values = await systemDefaults();
  return (
    // Remounted on a new saved state, so the NPWP shows as stored (digits only).
    <SystemDefaultForm
      key={values.company_npwp ?? ""}
      page="company"
      values={values}
      options={await settingOptions(values)}
      signers={await listSigners()}
      companyRegion={values.company_village_id ? await villageRegion(Number(values.company_village_id)) : null}
      canEdit={actorCan(actor, "COMPANY_PROFILE_EDIT")}
    />
  );
}
