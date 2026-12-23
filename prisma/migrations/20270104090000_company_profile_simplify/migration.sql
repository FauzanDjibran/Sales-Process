-- P412: Profil Perusahaan loses trade name, PKP, footer and the typed city /
-- province / postal code / tax address; the address is picked down to a
-- kelurahan (company_village_id) like a Partner's. Old typed regions cannot be
-- mapped to a kelurahan, so they are dropped and re-picked on the page.
DELETE FROM "sys_setting" WHERE "setting_key" IN (
  'company_trade_name', 'company_pkp_status', 'company_pkp_date', 'company_doc_footer',
  'company_city', 'company_province', 'company_postal_code', 'company_tax_address'
);
