-- Logistics and production say the same thing the same way (DB-Consistency-Review.md, P341 step 0).
-- Names, widened quantities and a few columns; no figure changes.

-- A1, A3, A4, A5: names
ALTER TABLE "prd_receipt_line" RENAME COLUMN "qty" TO "base_qty";
ALTER TABLE "prd_issue_line" RENAME COLUMN "qty" TO "base_qty";
ALTER TABLE "prd_transfer_line" RENAME COLUMN "qty" TO "base_qty";
ALTER TABLE "prd_tracking_link" RENAME COLUMN "qty" TO "base_qty";
ALTER TABLE "prd_grading_input" RENAME COLUMN "qty" TO "base_qty";
ALTER TABLE "prd_grading_output" RENAME COLUMN "qty" TO "base_qty";
ALTER TABLE "prd_work_line" RENAME COLUMN "qty" TO "base_qty";
ALTER TABLE "prd_aux_use" RENAME COLUMN "qty" TO "base_qty";
ALTER TABLE "prd_qc_check_line" RENAME COLUMN "qty" TO "base_qty";
ALTER TABLE "prd_kerja_line" RENAME COLUMN "qty" TO "base_qty";
ALTER TABLE "prd_job_order_input" RENAME COLUMN "qty" TO "base_qty";
ALTER TABLE "prd_box_component" RENAME COLUMN "qty" TO "base_qty";
ALTER TABLE "prd_bom_component" RENAME COLUMN "qty" TO "base_qty";
ALTER TABLE "log_receipt_note_tracking" RENAME COLUMN "tracking_seq" TO "seq";
ALTER TABLE "log_stock_transfer_receipt_tracking" RENAME COLUMN "pick_no" TO "seq";
ALTER TABLE "log_receipt_note_tracking" RENAME COLUMN "line_id" TO "receipt_note_line_id";
ALTER TABLE "log_stock_transfer_receipt_line" RENAME COLUMN "receipt_id" TO "stock_transfer_receipt_id";
ALTER TABLE "log_stock_transfer_receipt_tracking" RENAME COLUMN "receipt_line_id" TO "stock_transfer_receipt_line_id";
ALTER TABLE "log_stock_issue" RENAME COLUMN "cancel_reason" TO "status_reason";
ALTER TABLE "log_stock_transfer" RENAME COLUMN "cancel_reason" TO "status_reason";
ALTER TABLE "log_stock_transfer_receipt" RENAME COLUMN "cancel_reason" TO "status_reason";
ALTER TABLE "log_delivery_note" RENAME COLUMN "cancel_reason" TO "status_reason";
ALTER TABLE "log_receipt_note" RENAME COLUMN "cancel_reason" TO "status_reason";

-- A2: one word for a Stock Issue's purpose on both sides
UPDATE "prd_receipt" SET "purpose" = CASE "purpose" WHEN 'auxiliary' THEN 'auxiliary_issue' ELSE 'production_issue' END;

-- A6: who took a shipment in, on the sender's document; a Stock Receipt is the receiver's own
ALTER TABLE "prd_issue" ADD COLUMN "received_by" INTEGER;
ALTER TABLE "log_stock_issue" ADD COLUMN "received_by" INTEGER;
ALTER TABLE "log_stock_receipt" DROP COLUMN "received_at", DROP COLUMN "received_by";

-- B1: goods between Units are in transit, then received
ALTER TABLE "prd_transfer" ALTER COLUMN "status" TYPE "HandoverStatus"
  USING (CASE "status"::text WHEN 'Submitted' THEN 'InTransit' ELSE 'Received' END)::"HandoverStatus";
DROP TYPE "PrdTransferStatus";

-- C2: a document in base units keeps base_qty only
ALTER TABLE "log_stock_issue_line" DROP COLUMN "uom_id", DROP COLUMN "uom_factor", DROP COLUMN "qty";
ALTER TABLE "log_stock_issue_tracking" DROP COLUMN "qty";
ALTER TABLE "log_stock_transfer_line" DROP COLUMN "uom_id";
ALTER TABLE "log_stock_transfer_receipt_line" DROP COLUMN "uom_id";

-- C3: a Stock Issue pick is a bucket, status included
ALTER TABLE "log_stock_issue_tracking" ADD COLUMN "stock_status_id" INTEGER;
UPDATE "log_stock_issue_tracking" SET "stock_status_id" = (SELECT "id" FROM "sys_stock_status" WHERE "status_label" = 'TERSEDIA');
ALTER TABLE "log_stock_issue_tracking" ALTER COLUMN "stock_status_id" SET NOT NULL;
DROP INDEX "log_stock_issue_tracking_pick_key";
CREATE UNIQUE INDEX "log_stock_issue_tracking_pick_key" ON "log_stock_issue_tracking" ("stock_issue_line_id", "tracking_id", "location_id", "stock_status_id") NULLS NOT DISTINCT;

-- C4: a stock status is always named
UPDATE "log_receipt_note_tracking" SET "stock_status_id" = (SELECT "id" FROM "sys_stock_status" WHERE "status_label" = 'TERSEDIA') WHERE "stock_status_id" IS NULL;
ALTER TABLE "log_receipt_note_tracking" ALTER COLUMN "stock_status_id" SET NOT NULL;
UPDATE "log_stock_receipt_tracking" SET "stock_status_id" = (SELECT "id" FROM "sys_stock_status" WHERE "status_label" = 'TERSEDIA') WHERE "stock_status_id" IS NULL;
ALTER TABLE "log_stock_receipt_tracking" ALTER COLUMN "stock_status_id" SET NOT NULL;

-- C5: a received No. Stok names the lot it became
ALTER TABLE "log_stock_receipt_tracking" ADD COLUMN "tracking_id" INTEGER;
UPDATE "log_stock_receipt_tracking" rt SET "tracking_id" = t."id"
  FROM "log_stock_receipt_line" l, "log_stock_receipt" r, "log_stock_tracking" t
  WHERE l."id" = rt."stock_receipt_line_id" AND r."id" = l."stock_receipt_id"
    AND r."status" IN ('Received', 'Posted') AND t."tracking_no" = rt."tracking_no";

-- C1: quantities the stock books move carry six decimals, as the books do
ALTER TABLE "log_stock_issue_line" ALTER COLUMN "base_qty" TYPE DECIMAL(18,6);
ALTER TABLE "log_stock_issue_tracking" ALTER COLUMN "base_qty" TYPE DECIMAL(18,6);
ALTER TABLE "log_stock_transfer_line" ALTER COLUMN "base_qty" TYPE DECIMAL(18,6), ALTER COLUMN "received_qty" TYPE DECIMAL(18,6);
ALTER TABLE "log_stock_transfer_tracking" ALTER COLUMN "base_qty" TYPE DECIMAL(18,6), ALTER COLUMN "received_qty" TYPE DECIMAL(18,6);
ALTER TABLE "log_stock_transfer_receipt_line" ALTER COLUMN "base_qty" TYPE DECIMAL(18,6);
ALTER TABLE "log_stock_transfer_receipt_tracking" ALTER COLUMN "base_qty" TYPE DECIMAL(18,6);
ALTER TABLE "log_delivery_note_line" ALTER COLUMN "base_qty" TYPE DECIMAL(18,6), ALTER COLUMN "returned_qty" TYPE DECIMAL(18,6);
ALTER TABLE "log_delivery_note_tracking" ALTER COLUMN "base_qty" TYPE DECIMAL(18,6);
ALTER TABLE "log_receipt_note_line" ALTER COLUMN "base_qty" TYPE DECIMAL(18,6);
ALTER TABLE "log_receipt_note_tracking" ALTER COLUMN "base_qty" TYPE DECIMAL(18,6);
ALTER TABLE "log_receipt_note_weighting" ALTER COLUMN "qty_bonus" TYPE DECIMAL(18,6);
ALTER TABLE "prd_bom_component" ALTER COLUMN "base_qty" TYPE DECIMAL(18,6);

-- Keys and indexes take the new column names
ALTER TABLE "log_receipt_note_tracking" RENAME CONSTRAINT "log_receipt_note_tracking_line_id_fkey" TO "log_receipt_note_tracking_receipt_note_line_id_fkey";
ALTER TABLE "log_stock_transfer_receipt_line" RENAME CONSTRAINT "log_stock_transfer_receipt_line_receipt_id_fkey" TO "log_stock_transfer_receipt_line_stock_transfer_receipt_id_fkey";
ALTER TABLE "log_stock_transfer_receipt_tracking" RENAME CONSTRAINT "log_stock_transfer_receipt_tracking_receipt_line_id_fkey" TO "log_stock_transfer_receipt_tracking_stock_transfer_receipt_fkey";
ALTER INDEX "log_receipt_note_tracking_line_id_tracking_seq_key" RENAME TO "log_receipt_note_tracking_receipt_note_line_id_seq_key";
ALTER INDEX "log_stock_transfer_receipt_line_receipt_id_line_no_key" RENAME TO "log_stock_transfer_receipt_line_stock_transfer_receipt_id_l_key";
ALTER INDEX "log_stock_transfer_receipt_line_receipt_id_stock_transfer_l_key" RENAME TO "log_stock_transfer_receipt_line_stock_transfer_receipt_id_s_key";
ALTER INDEX "log_stock_transfer_receipt_tracking_receipt_line_id_pick_no_key" RENAME TO "log_stock_transfer_receipt_tracking_stock_transfer_receipt__key";
ALTER TABLE "log_receipt_note_weighting" RENAME COLUMN "receipt_line_id" TO "receipt_note_line_id";
ALTER TABLE "log_receipt_note_weighting" RENAME CONSTRAINT "log_receipt_note_weighting_receipt_line_id_fkey" TO "log_receipt_note_weighting_receipt_note_line_id_fkey";
ALTER INDEX "log_receipt_note_weighting_receipt_line_id_key" RENAME TO "log_receipt_note_weighting_receipt_note_line_id_key";
