-- Line from the Stock Issue, Standard Cost by posting date (Line-Rate-Plan.md). A No. Stok is
-- stamped with the Line its Stock Issue named and the routings active when it came in; the
-- Standard Cost is no longer locked on goods but read by the posting's date. Stamps made before
-- have no Line, so the production data of development is reset first.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "prd_tracking_info") OR EXISTS (SELECT 1 FROM "prd_partai")
     OR EXISTS (SELECT 1 FROM "log_stock_issue" WHERE "purpose" = 'production_issue') THEN
    RAISE EXCEPTION 'Data produksi masih ada: jalankan db:reset-production -- --apply dulu (Line-Rate-Plan).';
  END IF;
END $$;

-- Standard Cost: the day each version begins; versions made before begin the day they were made.
ALTER TABLE "prd_rate_version" ADD COLUMN "effective_from" DATE;
UPDATE "prd_rate_version" SET "effective_from" = ("created_at" AT TIME ZONE 'Asia/Jakarta')::date;
ALTER TABLE "prd_rate_version" ALTER COLUMN "effective_from" SET NOT NULL;
CREATE UNIQUE INDEX "prd_rate_version_effective_from_key" ON "prd_rate_version"("effective_from");

ALTER TABLE "connect_prd_rate_version" ADD COLUMN "effective_from" DATE;
UPDATE "connect_prd_rate_version" c SET "effective_from" = v."effective_from" FROM "prd_rate_version" v WHERE v."id" = c."id";
ALTER TABLE "connect_prd_rate_version" ALTER COLUMN "effective_from" SET NOT NULL;
CREATE UNIQUE INDEX "connect_prd_rate_version_effective_from_key" ON "connect_prd_rate_version"("effective_from");

CREATE OR REPLACE FUNCTION "connect_prd_rate_version_sync"() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "connect_prd_rate_version" WHERE "id" = OLD."id";
    RETURN OLD;
  END IF;
  INSERT INTO "connect_prd_rate_version" ("id", "rate_code", "rate_label", "rate_name", "status", "effective_from") VALUES (NEW."id", NEW."rate_code", NEW."rate_label", NEW."rate_name", NEW."status", NEW."effective_from")
  ON CONFLICT ("id") DO UPDATE SET "rate_code" = EXCLUDED."rate_code", "rate_label" = EXCLUDED."rate_label", "rate_name" = EXCLUDED."rate_name", "status" = EXCLUDED."status", "effective_from" = EXCLUDED."effective_from";
  RETURN NEW;
END $$;

-- The partai no longer keeps a version.
ALTER TABLE "prd_partai" DROP CONSTRAINT "prd_partai_rate_version_id_fkey";
ALTER TABLE "prd_partai" DROP COLUMN "rate_version_id";

-- The stamp of a No. Stok.
ALTER TABLE "prd_tracking_info" DROP CONSTRAINT "prd_tracking_info_rate_version_id_fkey";
ALTER TABLE "prd_tracking_info" DROP CONSTRAINT "prd_tracking_info_routing_id_fkey";
ALTER TABLE "prd_tracking_info" DROP COLUMN "rate_version_id",
  ADD COLUMN "line_id" INTEGER NOT NULL,
  ADD COLUMN "line_routing_id" INTEGER NOT NULL,
  ALTER COLUMN "routing_id" SET NOT NULL;
CREATE INDEX "prd_tracking_info_line_id_idx" ON "prd_tracking_info"("line_id");
CREATE INDEX "prd_tracking_info_line_routing_id_idx" ON "prd_tracking_info"("line_routing_id");
ALTER TABLE "prd_tracking_info" ADD CONSTRAINT "prd_tracking_info_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "connect_prd_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_tracking_info" ADD CONSTRAINT "prd_tracking_info_routing_id_fkey" FOREIGN KEY ("routing_id") REFERENCES "connect_prd_routing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_tracking_info" ADD CONSTRAINT "prd_tracking_info_line_routing_id_fkey" FOREIGN KEY ("line_routing_id") REFERENCES "connect_prd_routing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The Stock Issue names its Line: Bahan ke Produksi always, any other purpose never.
ALTER TABLE "log_stock_issue" ADD COLUMN "line_id" INTEGER;
CREATE INDEX "log_stock_issue_line_id_idx" ON "log_stock_issue"("line_id");
ALTER TABLE "log_stock_issue" ADD CONSTRAINT "log_stock_issue_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "prd_line"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "log_stock_issue" ADD CONSTRAINT "log_stock_issue_line_purpose" CHECK (("purpose" = 'production_issue') = ("line_id" IS NOT NULL));

ALTER TABLE "connect_log_stock_issue" ADD COLUMN "line_id" INTEGER;
CREATE INDEX "connect_log_stock_issue_line_id_idx" ON "connect_log_stock_issue"("line_id");
ALTER TABLE "connect_log_stock_issue" ADD CONSTRAINT "connect_log_stock_issue_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "connect_prd_line"("id") ON DELETE SET NULL ON UPDATE CASCADE;
