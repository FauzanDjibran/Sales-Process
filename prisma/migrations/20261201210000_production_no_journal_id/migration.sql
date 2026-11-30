-- A production document no longer names the ERP's journal (P341 step 6): the journal names the document
-- by its source pair, and what the posting said is in connect_prd_posting.
ALTER TABLE "prd_grading" DROP COLUMN "journal_id";
ALTER TABLE "prd_work" DROP COLUMN "journal_id";
ALTER TABLE "prd_kerja_line" DROP COLUMN "journal_id";
ALTER TABLE "prd_box" DROP COLUMN "journal_id";
ALTER TABLE "prd_job_order" DROP COLUMN "journal_id";
