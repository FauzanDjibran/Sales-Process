-- A Transfer Line fills one order of PPIC, each line one of its boxes (P437, step 2).
-- Both stay empty on documents made before orders existed.
ALTER TABLE "prd_line_transfer" ADD COLUMN "spread_order_id" INTEGER;
ALTER TABLE "prd_line_transfer_line" ADD COLUMN "spread_box_id" INTEGER;
CREATE UNIQUE INDEX "prd_line_transfer_spread_order_id_key" ON "prd_line_transfer"("spread_order_id");
CREATE UNIQUE INDEX "prd_line_transfer_line_spread_box_id_key" ON "prd_line_transfer_line"("spread_box_id");
ALTER TABLE "prd_line_transfer" ADD CONSTRAINT "prd_line_transfer_spread_order_id_fkey" FOREIGN KEY ("spread_order_id") REFERENCES "prd_spread_order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_line_transfer_line" ADD CONSTRAINT "prd_line_transfer_line_spread_box_id_fkey" FOREIGN KEY ("spread_box_id") REFERENCES "prd_spread_box"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
