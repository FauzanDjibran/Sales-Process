-- The value reports of production (P436). They show what goods cost, which the
-- floor does not see (P275), so only the Administrator has them until a role is
-- given them.

INSERT INTO "sys_permission" ("permission_code", "permission_name", "module", "updated_at") VALUES
  ('REPORT_PARTAI_CARD_VIEW', 'Lihat Kartu Partai', 'production', now()),
  ('REPORT_PRODUCTION_VALUE_VIEW', 'Lihat Kartu Nilai Produksi', 'production', now()),
  ('REPORT_WIP_VALUE_VIEW', 'Lihat Saldo Nilai Produksi', 'production', now())
ON CONFLICT ("permission_code") DO NOTHING;

INSERT INTO "sys_role_permission" ("role_id", "permission_id")
SELECT r."id", p."id" FROM "sys_role" r CROSS JOIN "sys_permission" p
WHERE r."is_system" AND r."role_label" = 'ADMIN' AND p."permission_code" IN ('REPORT_PARTAI_CARD_VIEW', 'REPORT_PRODUCTION_VALUE_VIEW', 'REPORT_WIP_VALUE_VIEW')
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
