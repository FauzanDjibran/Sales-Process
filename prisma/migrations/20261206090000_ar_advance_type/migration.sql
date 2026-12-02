-- Proforma Invoice as a type of Uang Muka Penjualan, and Tutup by hand (P361).
CREATE TYPE "ArAdvanceType" AS ENUM ('Advance', 'Proforma');
ALTER TABLE "fin_ar_advance" ADD COLUMN "advance_type" "ArAdvanceType" NOT NULL DEFAULT 'Advance';

ALTER TYPE "AdvanceStatus" ADD VALUE 'Closed' BEFORE 'Cancelled';

-- One reason for both final steps, as on the other documents.
ALTER TABLE "fin_ar_advance" RENAME COLUMN "cancel_reason" TO "status_reason";

-- Whoever may cancel a bill may close it.
INSERT INTO "sys_permission" ("permission_code", "permission_name", "module", "updated_at")
VALUES ('SALES_ADVANCE_CLOSE', 'Tutup Uang Muka Penjualan', 'finance', now())
ON CONFLICT ("permission_code") DO NOTHING;
INSERT INTO "sys_role_permission" ("role_id", "permission_id")
SELECT DISTINCT rp."role_id", m."id" FROM "sys_role_permission" rp
JOIN "sys_permission" p ON p."id" = rp."permission_id"
JOIN "sys_permission" m ON m."permission_code" = 'SALES_ADVANCE_CLOSE'
WHERE p."permission_code" = 'SALES_ADVANCE_CANCEL'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
