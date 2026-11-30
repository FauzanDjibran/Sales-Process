-- What a production posting tells the ERP is a connect_ row (P341 step 5): the posting, the value each
-- item's WIP moved and the Unit costs charged. The Unit costs were prd_cost_entry; they keep their rows.
CREATE TABLE "connect_prd_posting" (
  "id" SERIAL NOT NULL,
  "source_doc_type_id" INTEGER NOT NULL,
  "source_doc_id" INTEGER NOT NULL,
  "source_no" TEXT NOT NULL,
  "posting_date" DATE NOT NULL,
  "description" TEXT NOT NULL,
  "base_scrap_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  CONSTRAINT "connect_prd_posting_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "connect_prd_posting_source_doc_type_id_source_doc_id_idx" ON "connect_prd_posting"("source_doc_type_id", "source_doc_id");
CREATE INDEX "connect_prd_posting_posting_date_idx" ON "connect_prd_posting"("posting_date");

CREATE TABLE "connect_prd_posting_move" (
  "id" SERIAL NOT NULL,
  "prd_posting_id" INTEGER NOT NULL,
  "item_id" INTEGER NOT NULL,
  "base_amount" DECIMAL(18,2) NOT NULL,
  CONSTRAINT "connect_prd_posting_move_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "connect_prd_posting_move_prd_posting_id_idx" ON "connect_prd_posting_move"("prd_posting_id");
ALTER TABLE "connect_prd_posting_move" ADD CONSTRAINT "connect_prd_posting_move_prd_posting_id_fkey" FOREIGN KEY ("prd_posting_id") REFERENCES "connect_prd_posting"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "connect_prd_posting_move" ADD CONSTRAINT "connect_prd_posting_move_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The old cost entries: one posting per document and day, the moves before this unknown.
INSERT INTO "connect_prd_posting" ("source_doc_type_id", "source_doc_id", "source_no", "posting_date", "description")
SELECT DISTINCT "source_doc_type_id", "source_doc_id", "source_no", "posting_date", "source_no" FROM "prd_cost_entry";
ALTER TABLE "prd_cost_entry" RENAME TO "connect_prd_posting_cost";
ALTER TABLE "connect_prd_posting_cost" ADD COLUMN "prd_posting_id" INTEGER;
UPDATE "connect_prd_posting_cost" c SET "prd_posting_id" = p."id" FROM "connect_prd_posting" p
WHERE p."source_doc_type_id" = c."source_doc_type_id" AND p."source_doc_id" = c."source_doc_id" AND p."posting_date" = c."posting_date";
ALTER TABLE "connect_prd_posting_cost" ALTER COLUMN "prd_posting_id" SET NOT NULL;
ALTER TABLE "connect_prd_posting_cost" RENAME COLUMN "amount" TO "base_process_amount";
DROP INDEX IF EXISTS "prd_cost_entry_posting_date_idx";
DROP INDEX IF EXISTS "prd_cost_entry_source_doc_type_id_source_doc_id_idx";
ALTER TABLE "connect_prd_posting_cost" DROP COLUMN "posting_date", DROP COLUMN "source_doc_type_id", DROP COLUMN "source_doc_id", DROP COLUMN "source_no", DROP COLUMN "created_by", DROP COLUMN "created_at";
ALTER TABLE "connect_prd_posting_cost" ADD CONSTRAINT "connect_prd_posting_cost_prd_posting_id_fkey" FOREIGN KEY ("prd_posting_id") REFERENCES "connect_prd_posting"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "connect_prd_posting_cost_prd_posting_id_idx" ON "connect_prd_posting_cost"("prd_posting_id");

ALTER TABLE "connect_prd_posting_cost" RENAME CONSTRAINT "prd_cost_entry_pkey" TO "connect_prd_posting_cost_pkey";
ALTER TABLE "connect_prd_posting_cost" RENAME CONSTRAINT "prd_cost_entry_line_id_fkey" TO "connect_prd_posting_cost_line_id_fkey";
ALTER TABLE "connect_prd_posting_cost" RENAME CONSTRAINT "prd_cost_entry_rate_version_id_fkey" TO "connect_prd_posting_cost_rate_version_id_fkey";
ALTER TABLE "connect_prd_posting_cost" RENAME CONSTRAINT "prd_cost_entry_unit_id_fkey" TO "connect_prd_posting_cost_unit_id_fkey";
ALTER INDEX "prd_cost_entry_tracking_no_idx" RENAME TO "connect_prd_posting_cost_tracking_no_idx";
