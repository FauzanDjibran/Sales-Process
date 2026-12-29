-- Alur line produksi (P433, docs/produksi/Alur-Line-Produksi-Plan.md): a Line has a category, goods
-- carry their Line in the bucket, and a Transfer Line takes them from the Start line to a Main one.
-- The identities of goods already in production cannot be converted, so their data must be cleared
-- first (db:reset-production); nothing is deleted here.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "prd_ledger") OR EXISTS (SELECT 1 FROM "prd_transfer") OR EXISTS (SELECT 1 FROM "connect_log_stock_issue") THEN
    RAISE EXCEPTION 'Database ini masih memiliki data produksi. Bersihkan dulu dengan db:reset-production.';
  END IF;
END $$;

-- CreateEnum
CREATE TYPE "PrdLineType" AS ENUM ('Start', 'Main');

-- AlterEnum
ALTER TABLE "prd_transfer" DROP CONSTRAINT "prd_transfer_units_differ";
CREATE TYPE "PrdTransferKind_new" AS ENUM ('Push', 'Bstb', 'Start');
ALTER TABLE "prd_transfer" ALTER COLUMN "kind" TYPE "PrdTransferKind_new" USING ("kind"::text::"PrdTransferKind_new");
ALTER TYPE "PrdTransferKind" RENAME TO "PrdTransferKind_old";
ALTER TYPE "PrdTransferKind_new" RENAME TO "PrdTransferKind";
DROP TYPE "public"."PrdTransferKind_old";
ALTER TABLE "prd_transfer" ADD CONSTRAINT "prd_transfer_units_differ" CHECK ("kind" = 'Start' OR "from_unit_id" <> "to_unit_id");

-- DropForeignKey
ALTER TABLE "prd_tracking_info" DROP CONSTRAINT "prd_tracking_info_line_id_fkey";

-- DropForeignKey
ALTER TABLE "prd_tracking_info" DROP CONSTRAINT "prd_tracking_info_routing_id_fkey";

-- DropForeignKey
ALTER TABLE "prd_tracking_info" DROP CONSTRAINT "prd_tracking_info_tracking_id_fkey";

-- DropForeignKey
ALTER TABLE "prd_transfer" DROP CONSTRAINT "prd_transfer_line_id_fkey";

-- DropIndex
DROP INDEX "prd_balance_bucket_key";

-- AlterTable
ALTER TABLE "connect_prd_line" ADD COLUMN     "line_type" "PrdLineType" NOT NULL DEFAULT 'Main';

-- AlterTable
ALTER TABLE "prd_balance" ADD COLUMN     "line_id" INTEGER;

-- AlterTable
ALTER TABLE "prd_ledger" ADD COLUMN     "line_id" INTEGER;

-- AlterTable
ALTER TABLE "prd_line" ADD COLUMN     "line_type" "PrdLineType" NOT NULL DEFAULT 'Main';

-- AlterTable
ALTER TABLE "prd_transfer" DROP COLUMN "line_id",
DROP COLUMN "routing_id";

-- DropTable
DROP TABLE "prd_tracking_info";

-- CreateTable
CREATE TABLE "prd_line_transfer" (
    "id" SERIAL NOT NULL,
    "transfer_no" TEXT NOT NULL,
    "transfer_date" DATE NOT NULL,
    "from_unit_id" INTEGER NOT NULL,
    "to_unit_id" INTEGER NOT NULL,
    "from_line_id" INTEGER NOT NULL,
    "to_line_id" INTEGER NOT NULL,
    "partai_id" INTEGER,
    "status" "HandoverStatus" NOT NULL,
    "received_at" DATE,
    "received_by" INTEGER,
    "note" TEXT,
    "created_by" INTEGER NOT NULL,
    "updated_by" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prd_line_transfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prd_line_transfer_line" (
    "id" SERIAL NOT NULL,
    "line_transfer_id" INTEGER NOT NULL,
    "line_no" INTEGER NOT NULL,
    "item_id" INTEGER NOT NULL,
    "base_qty" DECIMAL(18,6) NOT NULL,
    "base_cost_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "job_id" INTEGER NOT NULL,
    "tracking_id" INTEGER NOT NULL,
    "tracking_no" TEXT NOT NULL,
    "transit_bucket_id" INTEGER NOT NULL,
    "to_bucket_id" INTEGER,

    CONSTRAINT "prd_line_transfer_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prd_line_transfer_input" (
    "id" SERIAL NOT NULL,
    "line_transfer_line_id" INTEGER NOT NULL,
    "seq" INTEGER NOT NULL,
    "bucket_id" INTEGER NOT NULL,
    "tracking_id" INTEGER NOT NULL,
    "base_qty" DECIMAL(18,6) NOT NULL,
    "base_cost_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,

    CONSTRAINT "prd_line_transfer_input_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "prd_line_transfer_transfer_no_key" ON "prd_line_transfer"("transfer_no");

-- CreateIndex
CREATE UNIQUE INDEX "prd_line_transfer_partai_id_key" ON "prd_line_transfer"("partai_id");

-- CreateIndex
CREATE INDEX "prd_line_transfer_from_unit_id_idx" ON "prd_line_transfer"("from_unit_id");

-- CreateIndex
CREATE INDEX "prd_line_transfer_to_unit_id_status_idx" ON "prd_line_transfer"("to_unit_id", "status");

-- CreateIndex
CREATE INDEX "prd_line_transfer_line_item_id_idx" ON "prd_line_transfer_line"("item_id");

-- CreateIndex
CREATE UNIQUE INDEX "prd_line_transfer_line_line_transfer_id_line_no_key" ON "prd_line_transfer_line"("line_transfer_id", "line_no");

-- CreateIndex
CREATE INDEX "prd_line_transfer_input_bucket_id_idx" ON "prd_line_transfer_input"("bucket_id");

-- CreateIndex
CREATE UNIQUE INDEX "prd_line_transfer_input_line_transfer_line_id_seq_key" ON "prd_line_transfer_input"("line_transfer_line_id", "seq");

-- CreateIndex
CREATE INDEX "prd_balance_line_id_idx" ON "prd_balance"("line_id");

-- CreateIndex
CREATE UNIQUE INDEX "prd_balance_bucket_key" ON "prd_balance"("tracking_id", "unit_id", "line_id", "stage", "unit_step_id", "partai_id", "job_id", "qc_check_id", "transit_doc_type_id", "transit_doc_id") NULLS NOT DISTINCT;

-- AddForeignKey
ALTER TABLE "prd_balance" ADD CONSTRAINT "prd_balance_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "connect_prd_line"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_line_transfer" ADD CONSTRAINT "prd_line_transfer_from_unit_id_fkey" FOREIGN KEY ("from_unit_id") REFERENCES "connect_ref_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_line_transfer" ADD CONSTRAINT "prd_line_transfer_to_unit_id_fkey" FOREIGN KEY ("to_unit_id") REFERENCES "connect_ref_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_line_transfer" ADD CONSTRAINT "prd_line_transfer_from_line_id_fkey" FOREIGN KEY ("from_line_id") REFERENCES "connect_prd_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_line_transfer" ADD CONSTRAINT "prd_line_transfer_to_line_id_fkey" FOREIGN KEY ("to_line_id") REFERENCES "connect_prd_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_line_transfer" ADD CONSTRAINT "prd_line_transfer_partai_id_fkey" FOREIGN KEY ("partai_id") REFERENCES "prd_partai"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_line_transfer_line" ADD CONSTRAINT "prd_line_transfer_line_line_transfer_id_fkey" FOREIGN KEY ("line_transfer_id") REFERENCES "prd_line_transfer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_line_transfer_line" ADD CONSTRAINT "prd_line_transfer_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "connect_m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_line_transfer_line" ADD CONSTRAINT "prd_line_transfer_line_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "prd_job"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_line_transfer_input" ADD CONSTRAINT "prd_line_transfer_input_line_transfer_line_id_fkey" FOREIGN KEY ("line_transfer_line_id") REFERENCES "prd_line_transfer_line"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_ledger" ADD CONSTRAINT "prd_ledger_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "connect_prd_line"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Terima makes a partai, no longer a No. Job; no receipt line exists yet, checked above.
ALTER TABLE "prd_receipt_line" DROP COLUMN "job_id", ADD COLUMN "partai_id" INTEGER;

-- Goods always have a Line; only bahan penolong is a balance of the Unit alone.
ALTER TABLE "prd_balance" ADD CONSTRAINT "prd_balance_line" CHECK ("auxiliary" OR "line_id" IS NOT NULL);
ALTER TABLE "prd_line_transfer" ADD CONSTRAINT "prd_line_transfer_lines_differ" CHECK ("from_line_id" <> "to_line_id");
ALTER TABLE "prd_line_transfer_line" ADD CONSTRAINT "prd_line_transfer_line_qty" CHECK ("base_qty" > 0);
ALTER TABLE "prd_line_transfer_input" ADD CONSTRAINT "prd_line_transfer_input_qty" CHECK ("base_qty" > 0);

-- The copy of a Line carries its category.
CREATE OR REPLACE FUNCTION "connect_prd_line_sync"() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "connect_prd_line" WHERE "id" = OLD."id";
    RETURN OLD;
  END IF;
  INSERT INTO "connect_prd_line" ("id", "line_code", "line_label", "line_name", "line_type", "status") VALUES (NEW."id", NEW."line_code", NEW."line_label", NEW."line_name", NEW."line_type", NEW."status")
  ON CONFLICT ("id") DO UPDATE SET "line_code" = EXCLUDED."line_code", "line_label" = EXCLUDED."line_label", "line_name" = EXCLUDED."line_name", "line_type" = EXCLUDED."line_type", "status" = EXCLUDED."status";
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION "connect_prd_routing_step_sync"() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "connect_prd_routing_step" WHERE "id" = OLD."id";
    RETURN OLD;
  END IF;
  INSERT INTO "connect_prd_routing_step" ("id", "routing_id", "seq", "unit_id", "is_checkpoint", "is_skippable") VALUES (NEW."id", NEW."routing_id", NEW."seq", NEW."unit_id", NEW."is_checkpoint", NEW."is_skippable")
  ON CONFLICT ("id") DO UPDATE SET "routing_id" = EXCLUDED."routing_id", "seq" = EXCLUDED."seq", "unit_id" = EXCLUDED."unit_id", "is_checkpoint" = EXCLUDED."is_checkpoint", "is_skippable" = EXCLUDED."is_skippable";
  RETURN NEW;
END $$;

-- With no goods in production, what earlier goods used no longer locks a routing or a process.
DELETE FROM "connect_prd_usage" WHERE "source_table" IN ('prd_routing', 'ref_unit_step');

-- The steps up to Buat Partai leave every routing and become the routing of a Start line, one per
-- different run of steps among the active routings.
DO $$
DECLARE r RECORD; cut INT; n INT := 0; line INT; route INT; suffix TEXT;
BEGIN
  FOR r IN
    SELECT min(id) AS id, min(created_by) AS created_by FROM (
      SELECT p."id", p."created_by", (SELECT string_agg(s."unit_id"::text, ',' ORDER BY s."seq") FROM "prd_routing_step" s
        WHERE s."routing_id" = p."id" AND s."seq" <= (SELECT f."seq" FROM "prd_routing_step" f WHERE f."routing_id" = p."id" AND f."forms_partai")) AS units
      FROM "prd_routing" p WHERE p."status" = 'Active'
    ) t WHERE units IS NOT NULL GROUP BY units ORDER BY count(*) DESC, min(id)
  LOOP
    n := n + 1;
    suffix := CASE WHEN n = 1 THEN '' ELSE n::text END;
    INSERT INTO "prd_line" ("line_code", "line_label", "line_name", "line_type", "created_by", "updated_at")
    SELECT 'line.' || lpad((coalesce(max(split_part("line_code", '.', 2)::int), 0) + 1)::text, 4, '0'), 'PSP' || suffix, trim('Persiapan ' || suffix), 'Start', r.created_by, now() FROM "prd_line"
    RETURNING "id" INTO line;
    INSERT INTO "prd_routing" ("routing_code", "routing_label", "routing_name", "line_id", "created_by", "updated_at")
    SELECT 'rout.' || lpad((coalesce(max(split_part("routing_code", '.', 2)::int), 0) + 1)::text, 4, '0'), 'PSP' || suffix || '-1', trim('Persiapan ' || suffix), line, r.created_by, now() FROM "prd_routing"
    RETURNING "id" INTO route;
    INSERT INTO "prd_routing_step" ("routing_id", "seq", "unit_id", "is_checkpoint", "is_skippable")
    SELECT route, s."seq", s."unit_id", false, s."is_skippable" FROM "prd_routing_step" s
    WHERE s."routing_id" = r.id AND s."seq" <= (SELECT f."seq" FROM "prd_routing_step" f WHERE f."routing_id" = r.id AND f."forms_partai");
  END LOOP;
  FOR r IN SELECT "routing_id" AS id, "seq" FROM "prd_routing_step" WHERE "forms_partai" LOOP
    cut := r.seq;
    DELETE FROM "prd_routing_step" WHERE "routing_id" = r.id AND "seq" <= cut;
    -- in two moves, so (routing_id, seq) stays unique on the way
    UPDATE "prd_routing_step" SET "seq" = -"seq" WHERE "routing_id" = r.id;
    UPDATE "prd_routing_step" SET "seq" = -"seq" - cut WHERE "routing_id" = r.id;
  END LOOP;
END $$;

ALTER TABLE "prd_routing_step" DROP COLUMN "forms_partai";
ALTER TABLE "connect_prd_routing_step" DROP COLUMN "forms_partai";
