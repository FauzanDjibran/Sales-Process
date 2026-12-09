-- One quantity in production (P377, Satu-Qty-Plan.md): every good is its quantity in its item's
-- base unit, read with that unit; no gram beside it. A piece is one No. Stok whose quantity is
-- its weight, a kotak is quantity 1. The production data of development is reset first.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "prd_ledger") THEN
    RAISE EXCEPTION 'prd_ledger masih berisi data: jalankan db:reset-production -- --apply dulu (P377).';
  END IF;
END $$;

-- What stays of a figure is the quantity it already had.
ALTER TABLE "prd_grading" DROP COLUMN "grams";
ALTER TABLE "prd_grading_input" DROP COLUMN "grams";
ALTER TABLE "prd_grading_output" DROP COLUMN "grams";
ALTER TABLE "prd_mixing" DROP COLUMN "grams";
ALTER TABLE "prd_mixing_input" DROP COLUMN "grams";
ALTER TABLE "prd_mixing_output" DROP COLUMN "grams";
ALTER TABLE "prd_packing" DROP COLUMN "grams";
ALTER TABLE "prd_packing_input" DROP COLUMN "grams";
ALTER TABLE "prd_packing_line" DROP COLUMN "grams";
ALTER TABLE "prd_job_order_input" DROP COLUMN "grams";
ALTER TABLE "prd_assign_line" DROP COLUMN "grams";
ALTER TABLE "prd_cleaning_line" DROP COLUMN "grams";
ALTER TABLE "prd_transfer_line" DROP COLUMN "grams";
ALTER TABLE "prd_issue_line" DROP COLUMN "grams";
ALTER TABLE "connect_prd_issue_line" DROP COLUMN "grams";
ALTER TABLE "log_stock_receipt_tracking" DROP COLUMN "grams";
ALTER TABLE "prd_tracking_info" DROP COLUMN "grams";
ALTER TABLE "prd_tracking_info" DROP COLUMN "form";
DROP TYPE "PrdStockForm";

-- Where gram was the only figure, it becomes the quantity.
ALTER TABLE "prd_job_order_line" RENAME COLUMN "grams" TO "base_qty";
ALTER TABLE "prd_job_order_line" RENAME CONSTRAINT "prd_job_order_line_grams_positive" TO "prd_job_order_line_qty_positive";
ALTER TABLE "connect_prd_posting_cost" RENAME COLUMN "grams" TO "base_qty";
