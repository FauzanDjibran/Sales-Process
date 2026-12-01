-- P354: the connector table review (Connector-Table-Review.md §5, T1–T9, E2, B3).
-- Names and needless copies only; no figure changes.

-- T6, T7, T8, T5, T9, E2: renames in place, on the source and its copy alike.
ALTER TABLE "prd_rate_version_line" RENAME COLUMN "version_id" TO "rate_version_id";
ALTER TABLE "connect_prd_rate_version_line" RENAME COLUMN "version_id" TO "rate_version_id";
ALTER TABLE "prd_bom_component" RENAME COLUMN "sort_order" TO "seq";
ALTER TABLE "connect_prd_bom_component" RENAME COLUMN "sort_order" TO "seq";
ALTER TABLE "ref_unit" RENAME COLUMN "allow_reproses" TO "allow_rework";
ALTER TABLE "connect_ref_unit" RENAME COLUMN "allow_reproses" TO "allow_rework";
ALTER TABLE "connect_prd_posting_move" RENAME COLUMN "base_amount" TO "base_cost_amount";
ALTER TABLE "connect_prd_usage" RENAME COLUMN "first_used_on" TO "first_used_date";
ALTER TABLE "prd_job_order" RENAME COLUMN "doc_date" TO "job_order_date";

-- The copy triggers name the renamed columns.
CREATE OR REPLACE FUNCTION connect_prd_rate_version_line_sync() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "connect_prd_rate_version_line" WHERE "id" = OLD."id";
    RETURN OLD;
  END IF;
  INSERT INTO "connect_prd_rate_version_line" ("id", "rate_version_id", "unit_id", "rate") VALUES (NEW."id", NEW."rate_version_id", NEW."unit_id", NEW."rate")
  ON CONFLICT ("id") DO UPDATE SET "rate_version_id" = EXCLUDED."rate_version_id", "unit_id" = EXCLUDED."unit_id", "rate" = EXCLUDED."rate";
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION connect_ref_unit_sync() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "connect_ref_unit" WHERE "id" = OLD."id";
    RETURN OLD;
  END IF;
  INSERT INTO "connect_ref_unit" ("id", "unit_code", "unit_label", "unit_name", "workstation_id", "allow_rework", "has_qc", "status") VALUES (NEW."id", NEW."unit_code", NEW."unit_label", NEW."unit_name", NEW."workstation_id", NEW."allow_rework", NEW."has_qc", NEW."status")
  ON CONFLICT ("id") DO UPDATE SET "unit_code" = EXCLUDED."unit_code", "unit_label" = EXCLUDED."unit_label", "unit_name" = EXCLUDED."unit_name", "workstation_id" = EXCLUDED."workstation_id", "allow_rework" = EXCLUDED."allow_rework", "has_qc" = EXCLUDED."has_qc", "status" = EXCLUDED."status";
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION connect_prd_bom_component_sync() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "connect_prd_bom_component" WHERE "id" = OLD."id";
    RETURN OLD;
  END IF;
  INSERT INTO "connect_prd_bom_component" ("id", "bom_id", "item_id", "base_qty", "seq") VALUES (NEW."id", NEW."bom_id", NEW."item_id", NEW."base_qty", NEW."seq")
  ON CONFLICT ("id") DO UPDATE SET "bom_id" = EXCLUDED."bom_id", "item_id" = EXCLUDED."item_id", "base_qty" = EXCLUDED."base_qty", "seq" = EXCLUDED."seq";
  RETURN NEW;
END $$;

-- T1: a Production Issue names its warehouse by the copy Produksi already holds.
ALTER TABLE "prd_issue" ADD COLUMN "warehouse_id" INTEGER;
UPDATE "prd_issue" i SET "warehouse_id" = w."id" FROM "connect_ref_warehouse" w WHERE w."warehouse_code" = i."warehouse_code";
ALTER TABLE "prd_issue" ALTER COLUMN "warehouse_id" SET NOT NULL;
ALTER TABLE "prd_issue" ADD CONSTRAINT "prd_issue_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "connect_ref_warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_issue" DROP COLUMN "warehouse_code", DROP COLUMN "warehouse_name";

-- T4: a Stock Receipt's No. Stok from production names its shipment line; the No. Job is read there.
ALTER TABLE "log_stock_receipt_tracking" ADD COLUMN "connect_prd_issue_line_id" INTEGER;
UPDATE "log_stock_receipt_tracking" t SET "connect_prd_issue_line_id" = cl."id"
  FROM "log_stock_receipt_line" l
  JOIN "log_stock_receipt" r ON r."id" = l."stock_receipt_id"
  JOIN "connect_prd_issue_line" cl ON cl."prd_issue_id" = r."connect_prd_issue_id"
  WHERE l."id" = t."stock_receipt_line_id" AND cl."tracking_no" = t."tracking_no";
ALTER TABLE "log_stock_receipt_tracking" ADD CONSTRAINT "log_stock_receipt_tracking_connect_prd_issue_line_id_fkey" FOREIGN KEY ("connect_prd_issue_line_id") REFERENCES "connect_prd_issue_line"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "log_stock_receipt_tracking" DROP COLUMN "job_no";

-- T2, T3: the Unit and the value choice are the shipment's.
ALTER TABLE "log_stock_receipt" DROP COLUMN "from_unit_id", DROP COLUMN "value_mode";

-- B3: a credit application has its own status enum.
CREATE TYPE "CreditApplicationStatus" AS ENUM ('Draft', 'Posted', 'Cancelled');
ALTER TABLE "fin_ar_credit_application" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "fin_ar_credit_application" ALTER COLUMN "status" TYPE "CreditApplicationStatus" USING "status"::text::"CreditApplicationStatus";
ALTER TABLE "fin_ar_credit_application" ALTER COLUMN "status" SET DEFAULT 'Draft';

-- Constraint and index names follow the renamed columns.
ALTER TABLE "connect_prd_rate_version_line" RENAME CONSTRAINT "connect_prd_rate_version_line_version_id_fkey" TO "connect_prd_rate_version_line_rate_version_id_fkey";
ALTER TABLE "prd_rate_version_line" RENAME CONSTRAINT "prd_rate_version_line_version_id_fkey" TO "prd_rate_version_line_rate_version_id_fkey";
ALTER INDEX "connect_prd_rate_version_line_version_id_idx" RENAME TO "connect_prd_rate_version_line_rate_version_id_idx";
ALTER INDEX "connect_prd_rate_version_line_version_id_unit_id_key" RENAME TO "connect_prd_rate_version_line_rate_version_id_unit_id_key";
ALTER INDEX "prd_rate_version_line_version_id_unit_id_key" RENAME TO "prd_rate_version_line_rate_version_id_unit_id_key";
