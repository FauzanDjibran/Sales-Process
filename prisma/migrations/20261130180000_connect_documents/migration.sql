-- Goods between the ERP and Produksi wait in a connect_ table on the receiving side (P341 steps 3-4).
-- The receiving document is made from one, whole (C-4); its Terima tells the sender through another.

-- ERP side: the inbox of P340 is the connector of the Production Issue.
ALTER TABLE "log_stock_receipt_inbox" RENAME TO "connect_prd_issue";
ALTER TABLE "connect_prd_issue" RENAME COLUMN "sent_no" TO "issue_no";
ALTER TABLE "connect_prd_issue" RENAME COLUMN "sent_date" TO "issue_date";
ALTER TABLE "connect_prd_issue" RENAME COLUMN "from_unit_id" TO "unit_id";
UPDATE "connect_prd_issue" c SET "unit_id" = u."id" FROM "ref_unit" u WHERE c."unit_id" IS NULL AND u."unit_label" = c."unit_label";
ALTER TABLE "connect_prd_issue" ALTER COLUMN "unit_id" SET NOT NULL;
ALTER TABLE "connect_prd_issue" DROP COLUMN "unit_label", DROP COLUMN "base_cost_amount", DROP COLUMN "created_by", DROP COLUMN "created_at";
ALTER TABLE "log_stock_receipt_inbox_line" RENAME TO "connect_prd_issue_line";
ALTER TABLE "connect_prd_issue_line" RENAME COLUMN "inbox_id" TO "prd_issue_id";
ALTER TABLE "log_stock_receipt" RENAME COLUMN "inbox_id" TO "connect_prd_issue_id";
ALTER INDEX "log_stock_receipt_one_per_inbox" RENAME TO "log_stock_receipt_one_per_shipment";

CREATE TABLE "connect_prd_receipt" (
  "id" SERIAL NOT NULL,
  "receipt_no" TEXT NOT NULL,
  "issue_no" TEXT NOT NULL,
  "receipt_date" DATE NOT NULL,
  CONSTRAINT "connect_prd_receipt_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "connect_prd_receipt_receipt_no_key" ON "connect_prd_receipt"("receipt_no");
CREATE INDEX "connect_prd_receipt_issue_no_idx" ON "connect_prd_receipt"("issue_no");
INSERT INTO "connect_prd_receipt" ("receipt_no", "issue_no", "receipt_date")
SELECT "receipt_no", "receipt_no", COALESCE("received_at", "sent_date") FROM "prd_receipt" WHERE "status" = 'Received';

-- Produksi side: the Stock Issue waiting for a Unit.
CREATE TYPE "PrdReceiptStatus" AS ENUM ('Draft', 'Received', 'Cancelled');
CREATE TABLE "connect_log_stock_issue" (
  "id" SERIAL NOT NULL,
  "issue_no" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "issue_date" DATE NOT NULL,
  "unit_id" INTEGER NOT NULL,
  "warehouse_id" INTEGER NOT NULL,
  "note" TEXT,
  CONSTRAINT "connect_log_stock_issue_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "connect_log_stock_issue_issue_no_key" ON "connect_log_stock_issue"("issue_no");
CREATE INDEX "connect_log_stock_issue_unit_id_idx" ON "connect_log_stock_issue"("unit_id");
CREATE TABLE "connect_log_stock_issue_line" (
  "id" SERIAL NOT NULL,
  "log_stock_issue_id" INTEGER NOT NULL,
  "seq" INTEGER NOT NULL,
  "item_id" INTEGER NOT NULL,
  "tracking_no" TEXT NOT NULL,
  "expiry_date" DATE,
  "base_qty" DECIMAL(18,6) NOT NULL,
  "base_cost_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  CONSTRAINT "connect_log_stock_issue_line_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "connect_log_stock_issue_line_qty_check" CHECK ("base_qty" > 0)
);
CREATE UNIQUE INDEX "connect_log_stock_issue_line_log_stock_issue_id_seq_key" ON "connect_log_stock_issue_line"("log_stock_issue_id", "seq");

INSERT INTO "connect_log_stock_issue" ("issue_no", "purpose", "issue_date", "unit_id", "warehouse_id", "note")
SELECT "issue_no", "purpose", "issue_date", "unit_id", "warehouse_id", "note" FROM "log_stock_issue"
WHERE "unit_id" IS NOT NULL AND "status" IN ('InTransit', 'Received') ORDER BY "id";
INSERT INTO "connect_log_stock_issue_line" ("log_stock_issue_id", "seq", "item_id", "tracking_no", "expiry_date", "base_qty", "base_cost_amount")
SELECT c."id", ROW_NUMBER() OVER (PARTITION BY c."id" ORDER BY l."line_no", t."pick_no"), l."item_id", t."tracking_no", t."expiry_date", t."base_qty", t."base_cost_amount"
FROM "connect_log_stock_issue" c
JOIN "log_stock_issue" s ON s."issue_no" = c."issue_no"
JOIN "log_stock_issue_line" l ON l."stock_issue_id" = s."id"
JOIN "log_stock_issue_tracking" t ON t."stock_issue_line_id" = l."id";

CREATE TABLE "connect_log_stock_receipt" (
  "id" SERIAL NOT NULL,
  "receipt_no" TEXT NOT NULL,
  "issue_no" TEXT NOT NULL,
  "receipt_date" DATE NOT NULL,
  CONSTRAINT "connect_log_stock_receipt_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "connect_log_stock_receipt_receipt_no_key" ON "connect_log_stock_receipt"("receipt_no");
CREATE INDEX "connect_log_stock_receipt_issue_no_idx" ON "connect_log_stock_receipt"("issue_no");
INSERT INTO "connect_log_stock_receipt" ("receipt_no", "issue_no", "receipt_date")
SELECT r."receipt_no", c."issue_no", r."receipt_date" FROM "log_stock_receipt" r JOIN "connect_prd_issue" c ON c."id" = r."connect_prd_issue_id" WHERE r."status" = 'Received';

-- The Production Receipt: a shipment waiting is no longer a receipt; a received one names its shipment.
DELETE FROM "prd_receipt_line" WHERE "receipt_id" IN (SELECT "id" FROM "prd_receipt" WHERE "status" = 'InTransit');
DELETE FROM "audit_log" WHERE "entity_key" = 'prd_receipt' AND "row_id" IN (SELECT "id" FROM "prd_receipt" WHERE "status" = 'InTransit');
DELETE FROM "prd_receipt" WHERE "status" = 'InTransit';
ALTER TABLE "prd_receipt" ADD COLUMN "connect_log_stock_issue_id" INTEGER, ADD COLUMN "receipt_date" DATE, ADD COLUMN "status_reason" TEXT;
UPDATE "prd_receipt" r SET "connect_log_stock_issue_id" = c."id", "receipt_date" = COALESCE(r."received_at", r."sent_date")
FROM "connect_log_stock_issue" c WHERE c."issue_no" = r."receipt_no";
ALTER TABLE "prd_receipt" ALTER COLUMN "connect_log_stock_issue_id" SET NOT NULL, ALTER COLUMN "receipt_date" SET NOT NULL;
ALTER TABLE "prd_receipt" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "prd_receipt" ALTER COLUMN "status" TYPE "PrdReceiptStatus" USING ('Received'::"PrdReceiptStatus");
ALTER TABLE "prd_receipt" ALTER COLUMN "status" SET DEFAULT 'Draft';
ALTER TABLE "prd_receipt" DROP COLUMN "purpose", DROP COLUMN "warehouse_code", DROP COLUMN "warehouse_name", DROP COLUMN "sent_date", DROP COLUMN "received_at", DROP COLUMN "received_by";
CREATE UNIQUE INDEX "prd_receipt_one_per_shipment" ON "prd_receipt"("connect_log_stock_issue_id") WHERE "status" <> 'Cancelled';

ALTER TABLE "prd_receipt_line" ADD COLUMN "connect_log_stock_issue_line_id" INTEGER;
UPDATE "prd_receipt_line" pl SET "connect_log_stock_issue_line_id" = cl."id"
FROM "prd_receipt" r, "connect_log_stock_issue_line" cl, "prd_tracking" t
WHERE r."id" = pl."receipt_id" AND cl."log_stock_issue_id" = r."connect_log_stock_issue_id" AND t."id" = pl."tracking_id" AND cl."tracking_no" = t."tracking_no";
ALTER TABLE "prd_receipt_line" ALTER COLUMN "connect_log_stock_issue_line_id" SET NOT NULL, ALTER COLUMN "bucket_id" SET NOT NULL;
ALTER TABLE "prd_receipt_line" DROP COLUMN "line_no", DROP COLUMN "item_id", DROP COLUMN "base_qty", DROP COLUMN "base_cost_amount";

-- Keys, indexes and constraints take their new names.
ALTER TABLE "connect_prd_issue" DROP CONSTRAINT "log_stock_receipt_inbox_from_unit_id_fkey";
ALTER TABLE "connect_prd_issue" RENAME CONSTRAINT "log_stock_receipt_inbox_pkey" TO "connect_prd_issue_pkey";
ALTER TABLE "connect_prd_issue_line" RENAME CONSTRAINT "log_stock_receipt_inbox_line_pkey" TO "connect_prd_issue_line_pkey";
CREATE INDEX "prd_receipt_connect_log_stock_issue_id_idx" ON "prd_receipt"("connect_log_stock_issue_id");
CREATE UNIQUE INDEX "prd_receipt_line_receipt_id_connect_log_stock_issue_line_id_key" ON "prd_receipt_line"("receipt_id", "connect_log_stock_issue_line_id");
ALTER TABLE "connect_prd_issue" RENAME CONSTRAINT "log_stock_receipt_inbox_warehouse_id_fkey" TO "connect_prd_issue_warehouse_id_fkey";
ALTER TABLE "connect_prd_issue_line" RENAME CONSTRAINT "log_stock_receipt_inbox_line_inbox_id_fkey" TO "connect_prd_issue_line_prd_issue_id_fkey";
ALTER TABLE "connect_prd_issue_line" RENAME CONSTRAINT "log_stock_receipt_inbox_line_item_id_fkey" TO "connect_prd_issue_line_item_id_fkey";
ALTER TABLE "log_stock_receipt" RENAME CONSTRAINT "log_stock_receipt_inbox_id_fkey" TO "log_stock_receipt_connect_prd_issue_id_fkey";
ALTER TABLE "prd_receipt" ADD CONSTRAINT "prd_receipt_connect_log_stock_issue_id_fkey" FOREIGN KEY ("connect_log_stock_issue_id") REFERENCES "connect_log_stock_issue"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_receipt_line" ADD CONSTRAINT "prd_receipt_line_connect_log_stock_issue_line_id_fkey" FOREIGN KEY ("connect_log_stock_issue_line_id") REFERENCES "connect_log_stock_issue_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "connect_prd_issue" ADD CONSTRAINT "connect_prd_issue_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "ref_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "connect_log_stock_issue" ADD CONSTRAINT "connect_log_stock_issue_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "connect_ref_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "connect_log_stock_issue" ADD CONSTRAINT "connect_log_stock_issue_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "connect_ref_warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "connect_log_stock_issue_line" ADD CONSTRAINT "connect_log_stock_issue_line_log_stock_issue_id_fkey" FOREIGN KEY ("log_stock_issue_id") REFERENCES "connect_log_stock_issue"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "connect_log_stock_issue_line" ADD CONSTRAINT "connect_log_stock_issue_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "connect_m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER INDEX "log_stock_receipt_inbox_sent_no_key" RENAME TO "connect_prd_issue_issue_no_key";
ALTER INDEX "log_stock_receipt_inbox_warehouse_id_idx" RENAME TO "connect_prd_issue_warehouse_id_idx";
ALTER INDEX "log_stock_receipt_inbox_line_inbox_id_seq_key" RENAME TO "connect_prd_issue_line_prd_issue_id_seq_key";
ALTER INDEX "log_stock_receipt_inbox_id_idx" RENAME TO "log_stock_receipt_connect_prd_issue_id_idx";
