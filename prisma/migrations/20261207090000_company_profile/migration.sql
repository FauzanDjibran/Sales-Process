-- Profil Perusahaan and Tanda Tangan Dokumen under Pengaturan (P362). Their
-- values are settings (sys_setting); only the permissions are new. Whoever
-- holds a System Default permission gets the matching ones, so nobody who
-- could set the company's name loses it.
INSERT INTO "sys_permission" ("permission_code", "permission_name", "module", "updated_at") VALUES
  ('MENU_COMPANY_PROFILE_ACCESS', 'Akses menu Profil Perusahaan', 'settings', now()),
  ('COMPANY_PROFILE_VIEW', 'Lihat Profil Perusahaan', 'settings', now()),
  ('COMPANY_PROFILE_EDIT', 'Ubah Profil Perusahaan', 'settings', now()),
  ('MENU_DOCUMENT_SIGNATURE_ACCESS', 'Akses menu Tanda Tangan Dokumen', 'settings', now()),
  ('DOCUMENT_SIGNATURE_VIEW', 'Lihat Tanda Tangan Dokumen', 'settings', now()),
  ('DOCUMENT_SIGNATURE_EDIT', 'Ubah Tanda Tangan Dokumen', 'settings', now())
ON CONFLICT ("permission_code") DO NOTHING;

INSERT INTO "sys_role_permission" ("role_id", "permission_id")
SELECT DISTINCT rp."role_id", m."id"
FROM "sys_role_permission" rp
JOIN "sys_permission" p ON p."id" = rp."permission_id"
JOIN (VALUES
  ('MENU_SYSTEM_DEFAULT_ACCESS', 'MENU_COMPANY_PROFILE_ACCESS'),
  ('SYSTEM_DEFAULT_VIEW', 'COMPANY_PROFILE_VIEW'),
  ('SYSTEM_DEFAULT_EDIT', 'COMPANY_PROFILE_EDIT'),
  ('MENU_SYSTEM_DEFAULT_ACCESS', 'MENU_DOCUMENT_SIGNATURE_ACCESS'),
  ('SYSTEM_DEFAULT_VIEW', 'DOCUMENT_SIGNATURE_VIEW'),
  ('SYSTEM_DEFAULT_EDIT', 'DOCUMENT_SIGNATURE_EDIT')
) AS g(from_code, to_code) ON g.from_code = p."permission_code"
JOIN "sys_permission" m ON m."permission_code" = g.to_code
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
