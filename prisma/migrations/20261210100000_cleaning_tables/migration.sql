-- The Cabut tables are named for cleaning (the user, 07/12/2026): prd_work → prd_cleaning and its
-- columns. Renamed in place, no data moves. The process value `Work`, routes and permission codes stay.
ALTER TYPE "PrdWorkStatus" RENAME TO "PrdCleaningStatus";
ALTER TYPE "PrdWorkType" RENAME TO "PrdCleaningType";

ALTER TABLE "prd_work" RENAME TO "prd_cleaning";
ALTER TABLE "prd_cleaning" RENAME COLUMN "work_no" TO "cleaning_no";
ALTER TABLE "prd_cleaning" RENAME COLUMN "work_date" TO "cleaning_date";
ALTER TABLE "prd_cleaning" RENAME COLUMN "work_type" TO "cleaning_type";
ALTER TABLE "prd_cleaning" RENAME CONSTRAINT "prd_work_pkey" TO "prd_cleaning_pkey";
ALTER TABLE "prd_cleaning" RENAME CONSTRAINT "prd_work_unit_id_fkey" TO "prd_cleaning_unit_id_fkey";
ALTER TABLE "prd_cleaning" RENAME CONSTRAINT "prd_work_unit_step_id_fkey" TO "prd_cleaning_unit_step_id_fkey";
ALTER TABLE "prd_cleaning" RENAME CONSTRAINT "prd_work_partai_id_fkey" TO "prd_cleaning_partai_id_fkey";
ALTER INDEX "prd_work_work_no_key" RENAME TO "prd_cleaning_cleaning_no_key";
ALTER INDEX "prd_work_unit_id_idx" RENAME TO "prd_cleaning_unit_id_idx";
ALTER SEQUENCE "prd_work_id_seq" RENAME TO "prd_cleaning_id_seq";

ALTER TABLE "prd_work_line" RENAME TO "prd_cleaning_line";
ALTER TABLE "prd_cleaning_line" RENAME COLUMN "work_id" TO "cleaning_id";
ALTER TABLE "prd_cleaning_line" RENAME COLUMN "work_bucket_id" TO "cleaning_bucket_id";
ALTER TABLE "prd_cleaning_line" RENAME CONSTRAINT "prd_work_line_pkey" TO "prd_cleaning_line_pkey";
ALTER TABLE "prd_cleaning_line" RENAME CONSTRAINT "prd_work_line_work_id_fkey" TO "prd_cleaning_line_cleaning_id_fkey";
ALTER TABLE "prd_cleaning_line" RENAME CONSTRAINT "prd_work_line_job_id_fkey" TO "prd_cleaning_line_job_id_fkey";
ALTER TABLE "prd_cleaning_line" RENAME CONSTRAINT "prd_work_line_employee_id_fkey" TO "prd_cleaning_line_employee_id_fkey";
ALTER TABLE "prd_cleaning_line" RENAME CONSTRAINT "prd_work_line_qty_positive" TO "prd_cleaning_line_qty_positive";
ALTER TABLE "prd_cleaning_line" RENAME CONSTRAINT "prd_work_line_closed_once" TO "prd_cleaning_line_closed_once";
ALTER INDEX "prd_work_line_work_id_line_no_key" RENAME TO "prd_cleaning_line_cleaning_id_line_no_key";
ALTER INDEX "prd_work_line_work_bucket_id_idx" RENAME TO "prd_cleaning_line_cleaning_bucket_id_idx";
ALTER SEQUENCE "prd_work_line_id_seq" RENAME TO "prd_cleaning_line_id_seq";

ALTER TABLE "prd_work_employee" RENAME TO "prd_cleaning_employee";
ALTER TABLE "prd_cleaning_employee" RENAME COLUMN "work_id" TO "cleaning_id";
ALTER TABLE "prd_cleaning_employee" RENAME CONSTRAINT "prd_work_employee_pkey" TO "prd_cleaning_employee_pkey";
ALTER TABLE "prd_cleaning_employee" RENAME CONSTRAINT "prd_work_employee_work_id_fkey" TO "prd_cleaning_employee_cleaning_id_fkey";
ALTER TABLE "prd_cleaning_employee" RENAME CONSTRAINT "prd_work_employee_employee_id_fkey" TO "prd_cleaning_employee_employee_id_fkey";
ALTER INDEX "prd_work_employee_work_id_employee_id_key" RENAME TO "prd_cleaning_employee_cleaning_id_employee_id_key";
ALTER SEQUENCE "prd_work_employee_id_seq" RENAME TO "prd_cleaning_employee_id_seq";

-- Where the database names the table by text: the document type and the audit trail.
UPDATE "sys_doc_type" SET "doc_table" = 'prd_cleaning' WHERE "doc_table" = 'prd_work';
UPDATE "audit_log" SET "entity_key" = 'prd_cleaning' WHERE "entity_key" = 'prd_work';
