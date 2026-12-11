-- Job Order only makes the Jobs (P386): no karyawan, no Mulai / Selesai; Assign comes after it.
-- The production data of development is reset first (db:reset-production).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "prd_job_order_line" WHERE "status" = 'Running') THEN
    RAISE EXCEPTION 'Masih ada baris Job Order yang Sedang Dikerjakan: jalankan db:reset-production -- --apply dulu (P386).';
  END IF;
END $$;

ALTER TABLE "prd_job_order_line" DROP CONSTRAINT "prd_job_order_line_finished";
ALTER TABLE "prd_job_order_line" DROP CONSTRAINT "prd_job_order_line_employee_id_fkey";
ALTER TABLE "prd_job_order_line" DROP COLUMN "employee_id", DROP COLUMN "status", DROP COLUMN "finished_at", DROP COLUMN "finished_by";
ALTER TABLE "prd_job_order" DROP COLUMN "status";
DROP TYPE "PrdJobOrderStatus";

DELETE FROM "sys_role_permission" WHERE "permission_id" IN (SELECT "id" FROM "sys_permission" WHERE "permission_code" = 'PRODUCTION_JOB_ORDER_FINISH');
DELETE FROM "sys_permission" WHERE "permission_code" = 'PRODUCTION_JOB_ORDER_FINISH';
UPDATE "sys_permission" SET "permission_name" = 'Posting Job Order', "description" = 'Mengambil input tiap baris menjadi No. Stok dan No. Job baru, yang lanjut ke proses berikutnya (Assign).' WHERE "permission_code" = 'PRODUCTION_JOB_ORDER_POST';
