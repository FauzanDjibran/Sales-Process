-- Makloon step 6: the Laporan HPP Makloon per Fiscal Period, given to every
-- role that may see the close.

INSERT INTO "sys_permission" ("permission_code", "permission_name", "module", "updated_at") VALUES
  ('REPORT_MAKLOON_HPP_VIEW', 'Lihat Laporan HPP Makloon', 'makloon', now())
ON CONFLICT ("permission_code") DO NOTHING;

INSERT INTO "sys_role_permission" ("role_id", "permission_id")
SELECT rp."role_id", p."id" FROM "sys_role_permission" rp
JOIN "sys_permission" v ON v."id" = rp."permission_id" AND v."permission_code" = 'MAKLOON_CLOSE_VIEW'
CROSS JOIN "sys_permission" p WHERE p."permission_code" = 'REPORT_MAKLOON_HPP_VIEW'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
