-- P355: the process that only passes goods through (Pengerjaan Unit, formerly Pass Through)
-- is Assign; the process with Mulai and Selesai (Kerja) is Pengerjaan, in code `work`.
-- Renames in place, the old `prd_work` first so its name is free for the Kerja tables.

-- 1. Pengerjaan Unit → Assign.
ALTER TABLE "prd_work" RENAME TO "prd_assign";
ALTER TABLE "prd_work_line" RENAME TO "prd_assign_line";
ALTER TABLE "prd_assign" RENAME COLUMN "work_no" TO "assign_no";
ALTER TABLE "prd_assign" RENAME COLUMN "work_date" TO "assign_date";
ALTER TABLE "prd_assign_line" RENAME COLUMN "work_id" TO "assign_id";
ALTER TABLE "prd_aux_use" RENAME COLUMN "work_id" TO "assign_id";
ALTER SEQUENCE "prd_work_id_seq" RENAME TO "prd_assign_id_seq";
ALTER SEQUENCE "prd_work_line_id_seq" RENAME TO "prd_assign_line_id_seq";
ALTER TABLE "prd_assign" RENAME CONSTRAINT "prd_work_pkey" TO "prd_assign_pkey";
ALTER TABLE "prd_assign" RENAME CONSTRAINT "prd_work_unit_id_fkey" TO "prd_assign_unit_id_fkey";
ALTER INDEX "prd_work_work_no_key" RENAME TO "prd_assign_assign_no_key";
ALTER INDEX "prd_work_unit_id_idx" RENAME TO "prd_assign_unit_id_idx";
ALTER TABLE "prd_assign_line" RENAME CONSTRAINT "prd_work_line_pkey" TO "prd_assign_line_pkey";
ALTER TABLE "prd_assign_line" RENAME CONSTRAINT "prd_work_line_work_id_fkey" TO "prd_assign_line_assign_id_fkey";
ALTER TABLE "prd_assign_line" RENAME CONSTRAINT "prd_work_line_employee_id_fkey" TO "prd_assign_line_employee_id_fkey";
ALTER INDEX "prd_work_line_work_id_line_no_key" RENAME TO "prd_assign_line_assign_id_line_no_key";
ALTER INDEX "prd_work_line_bucket_id_idx" RENAME TO "prd_assign_line_bucket_id_idx";
ALTER INDEX "prd_work_line_job_id_idx" RENAME TO "prd_assign_line_job_id_idx";
ALTER INDEX "prd_work_line_employee_id_idx" RENAME TO "prd_assign_line_employee_id_idx";
ALTER TABLE "prd_aux_use" RENAME CONSTRAINT "prd_aux_use_work_id_fkey" TO "prd_aux_use_assign_id_fkey";
ALTER INDEX "prd_aux_use_work_id_idx" RENAME TO "prd_aux_use_assign_id_idx";

-- 2. Kerja → Pengerjaan (`work`).
ALTER TYPE "PrdStepProcess" RENAME VALUE 'Kerja' TO 'Work';
ALTER TYPE "PrdKerjaStatus" RENAME TO "PrdWorkStatus";
ALTER TABLE "prd_kerja" RENAME TO "prd_work";
ALTER TABLE "prd_kerja_line" RENAME TO "prd_work_line";
ALTER TABLE "prd_work" RENAME COLUMN "kerja_no" TO "work_no";
ALTER TABLE "prd_work" RENAME COLUMN "kerja_date" TO "work_date";
ALTER TABLE "prd_work_line" RENAME COLUMN "kerja_id" TO "work_id";
ALTER SEQUENCE "prd_kerja_id_seq" RENAME TO "prd_work_id_seq";
ALTER SEQUENCE "prd_kerja_line_id_seq" RENAME TO "prd_work_line_id_seq";
ALTER TABLE "prd_work" RENAME CONSTRAINT "prd_kerja_pkey" TO "prd_work_pkey";
ALTER TABLE "prd_work" RENAME CONSTRAINT "prd_kerja_unit_id_fkey" TO "prd_work_unit_id_fkey";
ALTER TABLE "prd_work" RENAME CONSTRAINT "prd_kerja_unit_step_id_fkey" TO "prd_work_unit_step_id_fkey";
ALTER TABLE "prd_work" RENAME CONSTRAINT "prd_kerja_partai_id_fkey" TO "prd_work_partai_id_fkey";
ALTER INDEX "prd_kerja_kerja_no_key" RENAME TO "prd_work_work_no_key";
ALTER INDEX "prd_kerja_unit_id_idx" RENAME TO "prd_work_unit_id_idx";
ALTER TABLE "prd_work_line" RENAME CONSTRAINT "prd_kerja_line_pkey" TO "prd_work_line_pkey";
ALTER TABLE "prd_work_line" RENAME CONSTRAINT "prd_kerja_line_kerja_id_fkey" TO "prd_work_line_work_id_fkey";
ALTER TABLE "prd_work_line" RENAME CONSTRAINT "prd_kerja_line_job_id_fkey" TO "prd_work_line_job_id_fkey";
ALTER TABLE "prd_work_line" RENAME CONSTRAINT "prd_kerja_line_employee_id_fkey" TO "prd_work_line_employee_id_fkey";
ALTER TABLE "prd_work_line" RENAME CONSTRAINT "prd_kerja_line_qty_positive" TO "prd_work_line_qty_positive";
ALTER TABLE "prd_work_line" RENAME CONSTRAINT "prd_kerja_line_closed_once" TO "prd_work_line_closed_once";
ALTER INDEX "prd_kerja_line_kerja_id_line_no_key" RENAME TO "prd_work_line_work_id_line_no_key";
ALTER INDEX "prd_kerja_line_work_bucket_id_idx" RENAME TO "prd_work_line_work_bucket_id_idx";

-- 3. Permissions, document types and the audit trail follow, role grants kept.
UPDATE "sys_permission" SET "permission_code" = replace("permission_code", 'PRODUCTION_WORK_', 'PRODUCTION_ASSIGN_')
  WHERE "permission_code" LIKE 'PRODUCTION\_WORK\_%';
UPDATE "sys_permission" SET "permission_code" = replace("permission_code", 'PRODUCTION_KERJA_', 'PRODUCTION_WORK_')
  WHERE "permission_code" LIKE 'PRODUCTION\_KERJA\_%';
UPDATE "sys_doc_type" SET "doc_table" = 'prd_assign', "doc_label" = 'Assign', "doc_name" = 'Assign' WHERE "doc_table" = 'prd_work';
UPDATE "sys_doc_type" SET "doc_table" = 'prd_work', "doc_label" = 'Pengerjaan', "doc_name" = 'Pengerjaan' WHERE "doc_table" = 'prd_kerja';
UPDATE "audit_log" SET "entity_key" = 'prd_assign' WHERE "entity_key" = 'prd_work';
UPDATE "audit_log" SET "entity_key" = 'prd_work' WHERE "entity_key" = 'prd_kerja';
